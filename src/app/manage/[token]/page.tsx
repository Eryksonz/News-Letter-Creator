"use client";

import { use } from "react";
import { NewsletterDashboard } from "@/components/dashboard/NewsletterDashboard";

export default function ManageSubscriberPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = use(params);
  return <NewsletterDashboard manageToken={token} />;
}
