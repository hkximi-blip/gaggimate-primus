// Decode an image file to something canvas can draw, converting
// formats like HEIC whenever the browser can. Safari/iOS decode
// HEIC natively (createImageBitmap or <img>), Chrome usually
// cannot — callers surface an honest "convert to JPG" error then.
// Returns { source, width, height, close } or throws.
export async function decodeImageFile(file) {
  try {
    const bitmap = await createImageBitmap(file);
    return {
      source: bitmap,
      width: bitmap.width,
      height: bitmap.height,
      close: () => bitmap.close?.(),
    };
  } catch {
    // fall through to <img> decoding
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    if (!img.naturalWidth) throw new Error('empty image');
    return {
      source: img,
      width: img.naturalWidth,
      height: img.naturalHeight,
      close: () => URL.revokeObjectURL(url),
    };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

export const IMAGE_DECODE_ERROR =
  '这张图片浏览器解码不了（多为 HEIC 格式）。iPhone 可在「设置 → 相机 → 格式」选兼容性后重拍，或截图后上传截图，或转成 JPG/PNG 再试。';
