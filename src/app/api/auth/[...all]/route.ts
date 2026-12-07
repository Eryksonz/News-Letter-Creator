import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/lib/auth";
import { ensureSchema } from "@/lib/db";

const handlers = toNextJsHandler(auth);

async function wrap(fn: (req: Request) => Promise<Response>) {
  return async (req: Request) => {
    await ensureSchema();
    return fn(req);
  };
}

export const GET = async (req: Request) => (await wrap(handlers.GET))(req);
export const POST = async (req: Request) => (await wrap(handlers.POST))(req);
export const PATCH = async (req: Request) => (await wrap(handlers.PATCH))(req);
export const PUT = async (req: Request) => (await wrap(handlers.PUT))(req);
export const DELETE = async (req: Request) => (await wrap(handlers.DELETE))(req);
