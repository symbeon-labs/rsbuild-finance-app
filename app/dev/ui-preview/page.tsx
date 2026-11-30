import { notFound } from "next/navigation";
import { UiPreviewClient } from "./preview-client";

export default function UiPreviewPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <UiPreviewClient />;
}
