import { NextResponse } from "next/server";
import { extractText, getDocumentProxy } from "unpdf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const MAX_PDF_BYTES = 8 * 1024 * 1024; // 8 MB

export async function POST(request: Request) {
  try {
    const formData = await request.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "Upload a PDF file under the 'file' form field." },
        { status: 400 },
      );
    }
    if (!file.name.toLowerCase().endsWith(".pdf") && file.type !== "application/pdf") {
      return NextResponse.json(
        { error: "Only PDF files are supported by this endpoint." },
        { status: 400 },
      );
    }
    if (file.size > MAX_PDF_BYTES) {
      return NextResponse.json(
        { error: "PDF exceeds the 8 MB MVP upload limit." },
        { status: 400 },
      );
    }

    const buffer = new Uint8Array(await file.arrayBuffer());
    const pdf = await getDocumentProxy(buffer);
    const { totalPages, text } = await extractText(pdf, { mergePages: true });
    const cleaned = (text || "").replace(/\s+\n/g, "\n").replace(/[ \t]{2,}/g, " ").trim();

    if (!cleaned) {
      return NextResponse.json(
        {
          error:
            "No extractable text was found in this PDF (it may be a scanned image). Paste text directly instead.",
        },
        { status: 422 },
      );
    }

    const truncated = cleaned.length > 12000;
    return NextResponse.json({
      filename: file.name,
      totalPages,
      originalChars: cleaned.length,
      truncated,
      text: cleaned.slice(0, 12000),
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? `Failed to extract PDF text: ${err.message}`
            : "Could not parse the uploaded PDF.",
      },
      { status: 500 },
    );
  }
}
