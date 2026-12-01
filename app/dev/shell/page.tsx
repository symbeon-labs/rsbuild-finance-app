import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ShellPreview } from "./shell-preview";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Casca do workspace",
  robots: { index: false, follow: false }
};

export default function ShellPreviewPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <ShellPreview />;
}
