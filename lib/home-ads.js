export function normalizeHomeAd(input, { cloudName } = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { error: "Invalid home ad." };
  }

  const title = typeof input.title === "string" ? input.title.trim() : "";
  const description =
    typeof input.description === "string" ? input.description.trim() : "";
  if (title.length < 2 || title.length > 80) {
    return { error: "Title must be between 2 and 80 characters." };
  }
  if (description.length > 500) {
    return { error: "Description must be 500 characters or fewer." };
  }

  let imageUrl = input.imageUrl ?? null;
  if (imageUrl !== null) {
    if (typeof imageUrl !== "string" || imageUrl.length > 2048) {
      return { error: "Image URL is invalid." };
    }
    try {
      const parsed = new URL(imageUrl);
      if (
        !cloudName ||
        parsed.protocol !== "https:" ||
        parsed.hostname !== "res.cloudinary.com" ||
        !parsed.pathname.startsWith(`/${cloudName}/image/upload/`)
      ) {
        return { error: "Choose an image uploaded to this Cloudinary account." };
      }
      imageUrl = parsed.toString();
    } catch {
      return { error: "Image URL is invalid." };
    }
  }

  const actionType = input.actionType ?? "none";
  const actionLabel =
    typeof input.actionLabel === "string" ? input.actionLabel.trim() : "";
  const actionValue =
    typeof input.actionValue === "string" ? input.actionValue.trim() : "";
  if (!["none", "menu_category", "offers", "external_url"].includes(actionType)) {
    return { error: "Choose a supported button destination." };
  }
  if (actionType === "none") {
    if (actionLabel || actionValue) {
      return { error: "Remove the button label and destination for a card with no button." };
    }
  } else {
    if (!actionLabel || actionLabel.length > 40) {
      return { error: "Button text must be between 1 and 40 characters." };
    }
    if (actionType === "offers" && actionValue) {
      return { error: "Offers buttons do not need a destination value." };
    }
    if (actionType !== "offers" && !actionValue) {
      return { error: "Enter the button destination." };
    }
    if (actionType === "menu_category" && actionValue.length > 80) {
      return { error: "Menu category must be 80 characters or fewer." };
    }
    if (actionType === "external_url") {
      try {
        const url = new URL(actionValue);
        if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) {
          return { error: "External links must be a valid HTTP or HTTPS URL." };
        }
      } catch {
        return { error: "External links must be a valid HTTP or HTTPS URL." };
      }
    }
  }

  const active = input.active ?? true;
  if (typeof active !== "boolean") {
    return { error: "Active must be true or false." };
  }
  const position = input.position ?? 0;
  if (!Number.isSafeInteger(position) || position < 0) {
    return { error: "Position must be a non-negative whole number." };
  }

  return {
    data: {
      title,
      description,
      image_url: imageUrl,
      action_type: actionType,
      action_label: actionType === "none" ? null : actionLabel,
      action_value: actionType === "none" || actionType === "offers" ? null : actionValue,
      active,
      position
    }
  };
}
