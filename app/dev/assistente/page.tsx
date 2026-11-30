import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AssistantPreview } from "./assistant-preview";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Rubi, assistente contextual",
  robots: { index: false, follow: false }
};

export default function AssistantPreviewPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <AssistantPreview />;
}
