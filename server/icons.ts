import sharp from "sharp";
import { sql } from "./db.ts";

export const maxBytes = 1024 * 1024;

export async function normalizeIcon(bytes: Buffer) {
  const png = bytes
    .subarray(0, 8)
    .equals(Buffer.from("89504e470d0a1a0a", "hex"));
  const jpg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  const webp =
    bytes.toString("ascii", 0, 4) === "RIFF" &&
    bytes.toString("ascii", 8, 12) === "WEBP";
  if (bytes.length > maxBytes || !(png || jpg || webp)) return null;
  try {
    const image = await sharp(bytes, { limitInputPixels: 4096 * 4096 })
      .rotate()
      .resize(128, 128, { fit: "contain", background: "#00000000" })
      .webp({ quality: 88 })
      .toBuffer();
    return image.toString("base64");
  } catch {
    return null;
  }
}

export async function automaticIcon(website: string, rawUrl?: string) {
  // Only fixed image services receive requests. Submitted hosts never receive server traffic.
  const urls: string[] = [];
  if (rawUrl) urls.push(rawUrl);
  if (website)
    urls.push(
      "https://www.google.com/s2/favicons?sz=128&domain=" +
        encodeURIComponent(new URL(website).hostname),
    );
  for (const url of urls) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(4000) });
      if (
        !response.ok ||
        Number(response.headers.get("content-length")) > maxBytes
      )
        continue;
      const icon = await normalizeIcon(
        Buffer.from(await response.arrayBuffer()),
      );
      if (icon) return icon;
    } catch {
      /* The owner avatar is available even if discovery fails. */
    }
  }
  return null;
}

export async function serveIcon(id: string) {
  const [row] =
    await sql`select encode(icon,'base64') as data from projects where github_id=${id}`;
  if (!row?.data) return new Response(null, { status: 404 });
  return new Response(Buffer.from(row.data, "base64"), {
    headers: {
      "Content-Type": "image/webp",
      "Cache-Control": "public, max-age=86400",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
