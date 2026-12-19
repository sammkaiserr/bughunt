// Verifies an uploaded image by its real bytes. The client-supplied MIME type and file extension
// are chosen by the uploader, so neither is trusted: only the detected type is used for storage.
import { fileTypeFromBuffer } from 'file-type';
import { imageSize } from 'image-size';

export const MAX_BYTES = 2 * 1024 * 1024;
export const MAX_SIDE = 12_000;
export const MAX_PIXELS = 40_000_000; // a tiny file can still claim a gigantic canvas (decompression bomb)

const ALLOWED = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
const PNG_IEND = [0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82];

// A valid image with extra data glued on the end (a "polyglot") is rejected.
function hasTrailingData(b, mime) {
  const n = b.length;
  if (mime === 'image/png') return !PNG_IEND.every((v, i) => b[n - 12 + i] === v);
  if (mime === 'image/jpeg') {
    let end = n;
    while (end > 2 && b[end - 1] === 0x00) end--; // some cameras zero-pad
    return !(b[end - 2] === 0xff && b[end - 1] === 0xd9);
  }
  const declared = (b[4] | (b[5] << 8) | (b[6] << 16) | (b[7] << 24)) >>> 0; // WebP RIFF length
  return declared + 8 !== n;
}

/** @returns {Promise<{ok:true,mime:string,ext:string,width:number,height:number}|{ok:false,error:string}>} */
export async function inspectImage(buffer) {
  const bad = error => ({ ok: false, error });
  if (!buffer || buffer.length === 0) return bad('The file is empty');
  if (buffer.length > MAX_BYTES) return bad('Image must not exceed 2 MB');
  const bytes = new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.length);
  const detected = await fileTypeFromBuffer(bytes);
  if (!detected || !ALLOWED[detected.mime]) return bad('File is not a real PNG, JPG or WEBP image');
  if (hasTrailingData(bytes, detected.mime))
    return bad('Image file is damaged or has extra data attached');
  let width = 0;
  let height = 0;
  try {
    ({ width, height } = imageSize(bytes));
  } catch {
    return bad('Image file is damaged');
  }
  if (!width || !height) return bad('Image file is damaged');
  if (width > MAX_SIDE || height > MAX_SIDE || width * height > MAX_PIXELS)
    return bad('Image dimensions are too large');
  return { ok: true, mime: detected.mime, ext: ALLOWED[detected.mime], width, height };
}
