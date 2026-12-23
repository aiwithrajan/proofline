import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Proofline — Live AI Claim, Citation & Overclaim Verification",
  description:
    "Audit research drafts, essays, and policy briefs against OpenAlex, CrossRef, and arXiv to catch phantom citations, causal overclaims, numeric mismatches, and retracted papers.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#f7f5f0] text-[#16181d] selection:bg-[#1d3557]/15">
        {children}
      </body>
    </html>
  );
}
