import sodium from "libsodium-wrappers";
import { buildStandaloneRepoFiles } from "./repoBuilder";
import type { NewsletterProfile } from "./types";

const GH_API = "https://api.github.com";

export interface ProvisionRepoParams {
  accessToken: string;
  owner: string;
  repoName: string;
  isPrivate: boolean;
  profile: NewsletterProfile;
  geminiApiKey?: string;
  resendApiKey?: string;
  resendFrom?: string;
  triggerFirstRun: boolean;
}

export interface ProvisionRepoResult {
  repoUrl: string;
  actionsUrl: string;
  fullName: string;
  defaultBranch: string;
  filesCommitted: number;
  secretsSet: string[];
  firstRunTriggered: boolean;
  firstRunNote: string;
}

function ghHeaders(accessToken: string): Record<string, string> {
  return {
    Authorization: `Bearer ${accessToken}`,
    Accept: "application/vnd.github+json",
    "Content-Type": "application/json",
    "X-GitHub-Api-Version": "2022-11-28",
  };
}

async function sleep(ms: number) {
  await new Promise((r) => setTimeout(r, ms));
}

async function ghFetch<T = unknown>(
  accessToken: string,
  endpoint: string,
  init: RequestInit = {}
): Promise<{ status: number; data: T; rawText: string }> {
  const resp = await fetch(`${GH_API}${endpoint}`, {
    ...init,
    headers: {
      ...ghHeaders(accessToken),
      ...(init.headers || {}),
    },
  });
  const rawText = await resp.text();
  let data: T = {} as T;
  try {
    data = rawText ? (JSON.parse(rawText) as T) : ({} as T);
  } catch {
    // non-json response (e.g. 204 No Content)
  }
  return { status: resp.status, data, rawText };
}

export async function encryptGitHubSecret(
  publicKeyB64: string,
  secretValue: string
): Promise<string> {
  await sodium.ready;
  const keyBytes = sodium.from_base64(publicKeyB64, sodium.base64_variants.ORIGINAL);
  const msgBytes = sodium.from_string(secretValue);
  const encryptedBytes = sodium.crypto_box_seal(msgBytes, keyBytes);
  return sodium.to_base64(encryptedBytes, sodium.base64_variants.ORIGINAL);
}

export async function provisionGitHubRepo(
  params: ProvisionRepoParams
): Promise<ProvisionRepoResult> {
  const { accessToken, owner, isPrivate, profile } = params;
  const repoName = params.repoName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");

  if (!repoName) {
    throw new Error("Please choose a valid repository name.");
  }

  // 1. Create repository in the user's GitHub account
  const createRes = await ghFetch<{
    full_name?: string;
    html_url?: string;
    default_branch?: string;
    message?: string;
    errors?: { message?: string }[];
  }>(accessToken, "/user/repos", {
    method: "POST",
    body: JSON.stringify({
      name: repoName,
      description: `${profile.newsletter_title} — Automated personalized daily newsletter`,
      private: isPrivate,
      auto_init: true,
    }),
  });

  if (createRes.status === 422) {
    const detail = createRes.data.errors?.[0]?.message || createRes.data.message || "";
    throw new Error(
      `Could not create repository "${repoName}" (${detail || "it may already exist"}). Try another name.`
    );
  }
  if (createRes.status >= 400) {
    throw new Error(
      `GitHub failed to create repository (HTTP ${createRes.status}): ${createRes.data.message || createRes.rawText.slice(0, 200)}`
    );
  }

  const fullName = createRes.data.full_name || `${owner}/${repoName}`;
  const defaultBranch = createRes.data.default_branch || "main";
  const repoUrl = createRes.data.html_url || `https://github.com/${fullName}`;

  // 2. Fetch base commit SHA (retry briefly while GitHub finishes auto_init)
  let baseCommitSha = "";
  let baseTreeSha = "";
  for (let attempt = 0; attempt < 5; attempt++) {
    const refRes = await ghFetch<{ object?: { sha?: string } }>(
      accessToken,
      `/repos/${fullName}/git/ref/heads/${defaultBranch}`
    );
    if (refRes.status === 200 && refRes.data.object?.sha) {
      baseCommitSha = refRes.data.object.sha;
      const commitRes = await ghFetch<{ tree?: { sha?: string } }>(
        accessToken,
        `/repos/${fullName}/git/commits/${baseCommitSha}`
      );
      if (commitRes.status === 200 && commitRes.data.tree?.sha) {
        baseTreeSha = commitRes.data.tree.sha;
        break;
      }
    }
    await sleep(800);
  }
  if (!baseCommitSha || !baseTreeSha) {
    throw new Error("GitHub initialized the repo slowly; please retry in a moment.");
  }

  // 3. Build all standalone files and upload as Git blobs in batches
  const files = buildStandaloneRepoFiles(profile);
  const entries = Object.entries(files);
  const treeEntries: { path: string; mode: string; type: string; sha: string }[] = [];

  const BATCH_SIZE = 8;
  for (let i = 0; i < entries.length; i += BATCH_SIZE) {
    const batch = entries.slice(i, i + BATCH_SIZE);
    const results = await Promise.all(
      batch.map(async ([filePath, content]) => {
        const blobRes = await ghFetch<{ sha?: string; message?: string }>(
          accessToken,
          `/repos/${fullName}/git/blobs`,
          {
            method: "POST",
            body: JSON.stringify({
              content: Buffer.from(content, "utf-8").toString("base64"),
              encoding: "base64",
            }),
          }
        );
        if (blobRes.status >= 400 || !blobRes.data.sha) {
          throw new Error(
            `Failed uploading ${filePath} (HTTP ${blobRes.status}): ${blobRes.data.message || ""}`
          );
        }
        return { path: filePath, mode: "100644", type: "blob", sha: blobRes.data.sha };
      })
    );
    treeEntries.push(...results);
  }

  // 4. Create Git Tree, Commit, and update default branch ref atomically
  const treeRes = await ghFetch<{ sha?: string; message?: string }>(
    accessToken,
    `/repos/${fullName}/git/trees`,
    {
      method: "POST",
      body: JSON.stringify({
        base_tree: baseTreeSha,
        tree: treeEntries,
      }),
    }
  );
  if (treeRes.status >= 400 || !treeRes.data.sha) {
    throw new Error(`Failed creating Git tree: ${treeRes.data.message || treeRes.status}`);
  }

  const newCommitRes = await ghFetch<{ sha?: string; message?: string }>(
    accessToken,
    `/repos/${fullName}/git/commits`,
    {
      method: "POST",
      body: JSON.stringify({
        message: `Initialize ${profile.newsletter_title} from Briefing Studio`,
        tree: treeRes.data.sha,
        parents: [baseCommitSha],
      }),
    }
  );
  if (newCommitRes.status >= 400 || !newCommitRes.data.sha) {
    throw new Error(`Failed creating commit: ${newCommitRes.data.message || newCommitRes.status}`);
  }

  const updateRefRes = await ghFetch<{ message?: string }>(
    accessToken,
    `/repos/${fullName}/git/refs/heads/${defaultBranch}`,
    {
      method: "PATCH",
      body: JSON.stringify({
        sha: newCommitRes.data.sha,
        force: false,
      }),
    }
  );
  if (updateRefRes.status >= 400) {
    throw new Error(`Failed pushing commit to ${defaultBranch}: ${updateRefRes.data.message || updateRefRes.status}`);
  }

  // 5. Encrypt & upload GitHub Actions Secrets + Repository Variables
  const secretsSet: string[] = [];
  const pubKeyRes = await ghFetch<{ key_id?: string; key?: string }>(
    accessToken,
    `/repos/${fullName}/actions/secrets/public-key`
  );
  if (pubKeyRes.status === 200 && pubKeyRes.data.key_id && pubKeyRes.data.key) {
    const secretsToWrite: [string, string][] = [];
    if (params.geminiApiKey?.trim()) {
      secretsToWrite.push(["GEMINI_API_KEY", params.geminiApiKey.trim()]);
    }
    if (params.resendApiKey?.trim()) {
      secretsToWrite.push(["RESEND_API_KEY", params.resendApiKey.trim()]);
    }
    if (profile.user.email?.trim()) {
      secretsToWrite.push(["NEWS_DIGEST_CONTACT", profile.user.email.trim()]);
    }

    for (const [name, value] of secretsToWrite) {
      const encrypted = await encryptGitHubSecret(pubKeyRes.data.key, value);
      const secRes = await ghFetch(
        accessToken,
        `/repos/${fullName}/actions/secrets/${name}`,
        {
          method: "PUT",
          body: JSON.stringify({
            encrypted_value: encrypted,
            key_id: pubKeyRes.data.key_id,
          }),
        }
      );
      if (secRes.status < 300) {
        secretsSet.push(name);
      }
    }
  }

  // Set helpful Actions Variables (best-effort)
  const varsToWrite: [string, string][] = [
    ["RESEND_FROM", (params.resendFrom || "Daily Briefing <onboarding@resend.dev>").trim()],
    ["LLM_PROVIDER", "gemini"],
    ["SCORING_MODEL", "gemini-4-hydrogen"],
    ["DIGEST_MODEL", "gemini-4-hydrogen"],
  ];
  for (const [name, value] of varsToWrite) {
    await ghFetch(accessToken, `/repos/${fullName}/actions/variables`, {
      method: "POST",
      body: JSON.stringify({ name, value }),
    });
  }

  // 6. Trigger an immediate first run if requested and keys were provided
  let firstRunTriggered = false;
  let firstRunNote = "Your scheduled GitHub Actions workflow is active.";
  const hasBothKeys =
    secretsSet.includes("GEMINI_API_KEY") && secretsSet.includes("RESEND_API_KEY");

  if (params.triggerFirstRun && hasBothKeys) {
    for (let attempt = 0; attempt < 4; attempt++) {
      await sleep(1800);
      const dispatchRes = await ghFetch(
        accessToken,
        `/repos/${fullName}/actions/workflows/daily_digest.yml/dispatches`,
        {
          method: "POST",
          body: JSON.stringify({
            ref: defaultBranch,
            inputs: {
              force: "true",
              dry_run: "false",
            },
          }),
        }
      );
      if (dispatchRes.status === 204 || dispatchRes.status === 200) {
        firstRunTriggered = true;
        firstRunNote = `Your first issue is generating right now on GitHub Actions and will arrive at ${profile.user.email} in ~2–4 minutes!`;
        break;
      }
    }
    if (!firstRunTriggered) {
      firstRunNote =
        "Repo & secrets are ready! Open the Actions tab and click 'Run workflow' to send your first issue immediately.";
    }
  } else if (params.triggerFirstRun && !hasBothKeys) {
    firstRunNote =
      "Repo created! Add your GEMINI_API_KEY and RESEND_API_KEY under Settings → Secrets → Actions, then click 'Run workflow' in the Actions tab.";
  }

  return {
    repoUrl,
    actionsUrl: `${repoUrl}/actions`,
    fullName,
    defaultBranch,
    filesCommitted: entries.length,
    secretsSet,
    firstRunTriggered,
    firstRunNote,
  };
}
