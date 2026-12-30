export const MAX_PHOTO_EDGE = 2048;
/** Under 4 MB however that is counted. */
export const MAX_PHOTO_BYTES = 4_000_000;

/** Longer side and JPEG quality, tried in this order until the result fits. */
const ATTEMPTS = [
  [MAX_PHOTO_EDGE, 0.85],
  [MAX_PHOTO_EDGE, 0.7],
  [1536, 0.7],
  [1024, 0.7],
] as const;

/** An <img> and not createImageBitmap: it turns the picture as it was taken. */
function open(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = url;
  });
}

function draw(
  image: HTMLImageElement,
  maxEdge: number,
  quality: number,
): Promise<Blob | null> {
  const { naturalWidth, naturalHeight } = image;
  const scale = Math.min(1, maxEdge / Math.max(naturalWidth, naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(naturalHeight * scale));
  // Phones allow little canvas memory, so it is given back at once.
  const free = () => {
    canvas.width = 0;
    canvas.height = 0;
  };

  return new Promise<Blob | null>((resolve) => {
    const context = canvas.getContext("2d");
    if (!context) return resolve(null);
    // JPEG has no transparency, which would come out black.
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.imageSmoothingQuality = "high";
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(resolve, "image/jpeg", quality);
  }).finally(free);
}

/**
 * The picture in a file as a JPEG, drawn anew so that nothing else in the file,
 * such as the place it was taken, comes along. Null when the browser cannot do
 * that with this file; never rejects.
 */
export async function preparePhoto(file: Blob): Promise<Blob | null> {
  let url: string | undefined;
  try {
    url = URL.createObjectURL(file);
    const image = await open(url);
    // A picture without a size, as of some SVGs, would be one white pixel.
    if (!image?.naturalWidth || !image.naturalHeight) return null;
    for (const [maxEdge, quality] of ATTEMPTS) {
      const jpeg = await draw(image, maxEdge, quality);
      if (!jpeg) return null;
      if (jpeg.size <= MAX_PHOTO_BYTES) return jpeg;
    }

    return null;
  } catch {
    return null;
  } finally {
    if (url) URL.revokeObjectURL(url);
  }
}
