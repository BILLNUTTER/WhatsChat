
import ImageKit, { toFile } from "@imagekit/nodejs";

const IMAGEKIT_FOLDER = "/chatweaver/images";
const MAX_IMAGE_SIZE = 25 * 1024 * 1024;

let imageKitClient: ImageKit | null = null;

function getImageKitClient(): ImageKit {
  const privateKey = process.env.IMAGEKIT_PRIVATE_KEY;

  if (!privateKey) {
    throw new Error("ImageKit private key is not configured.");
  }

  if (!imageKitClient) {
    imageKitClient = new ImageKit({
      privateKey,
      maxRetries: 2,
      timeout: 60_000,
    });
  }

  return imageKitClient;
}

export function isImageKitConfigured(): boolean {
  return Boolean(
    process.env.IMAGEKIT_PRIVATE_KEY &&
    process.env.IMAGEKIT_URL_ENDPOINT,
  );
}

export interface ImageKitImageUpload {
  fileId: string;
  filePath: string;
  name: string;
  url: string;
  size: number;
}

export async function uploadImageToImageKit(
  buffer: Buffer,
  fileName: string,
  mimeType: string,
): Promise<ImageKitImageUpload> {
  if (!isImageKitConfigured()) {
    throw new Error("ImageKit is not configured.");
  }

  if (!mimeType.toLowerCase().startsWith("image/")) {
    throw new Error("Only images can be uploaded to ImageKit.");
  }

  if (!buffer.length || buffer.length > MAX_IMAGE_SIZE) {
    throw new Error("Invalid image size.");
  }

  const client = getImageKitClient();
  const file = await toFile(buffer, fileName);

  const uploaded = await client.files.upload({
    file,
    fileName,
    folder: IMAGEKIT_FOLDER,
    useUniqueFileName: true,
    isPrivateFile: true,
  });

  const fileId = uploaded.fileId;
  const filePath = uploaded.filePath;
  const url = uploaded.url;

  if (!fileId || !filePath || !url) {
    throw new Error("ImageKit returned incomplete upload information.");
  }

  return {
    fileId,
    filePath,
    name: uploaded.name ?? fileName,
    url,
    size: uploaded.size ?? buffer.length,
  };
}

export async function deleteImageFromImageKit(
  fileId: string,
): Promise<void> {
  if (!fileId) return;

  const client = getImageKitClient();
  await client.files.delete(fileId);
}

export function buildImageKitImageUrl(
  filePath: string,
  expiresInSeconds = 60,
): string {
  if (!isImageKitConfigured()) {
    throw new Error("ImageKit is not configured.");
  }

  if (!filePath.startsWith("/")) {
    throw new Error("Invalid ImageKit file path.");
  }

  const urlEndpoint = process.env.IMAGEKIT_URL_ENDPOINT!.replace(/\/+$/, "");
  const client = getImageKitClient();

  return client.helper.buildSrc({
    urlEndpoint,
    src: filePath,
    transformation: [
      {
        width: 1600,
        quality: 80,
      },
    ],
    signed: true,
    expiresIn: expiresInSeconds,
  });
}
