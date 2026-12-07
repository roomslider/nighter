const MAX_IMAGE_SIZE = 8 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/avif"]);

export async function uploadMenuImage(file, accessToken) {
  if (!ALLOWED_IMAGE_TYPES.has(file?.type)) {
    throw new Error("Choose a JPG, PNG, WebP, or AVIF image.");
  }
  if (file.size > MAX_IMAGE_SIZE) {
    throw new Error("Image must be 8 MB or smaller.");
  }

  const signatureResponse = await fetch("/api/admin/menu/upload-signature", {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store"
  });
  const signatureData = await signatureResponse.json();
  if (!signatureResponse.ok) {
    throw new Error(signatureData.error || "Could not authorize the Cloudinary upload.");
  }

  const formData = new FormData();
  formData.append("file", file);
  formData.append("api_key", signatureData.apiKey);
  formData.append("folder", signatureData.folder);
  formData.append("timestamp", String(signatureData.timestamp));
  formData.append("signature", signatureData.signature);

  const response = await fetch(
    `https://api.cloudinary.com/v1_1/${encodeURIComponent(signatureData.cloudName)}/image/upload`,
    { method: "POST", body: formData }
  );
  const result = await response.json();
  if (!response.ok || typeof result.secure_url !== "string") {
    throw new Error(result.error?.message || "Cloudinary could not upload this image.");
  }
  return result.secure_url;
}
