export async function shareOrCopy(data: ShareData, copyText: string) {
  if (navigator.share) {
    try {
      await navigator.share(data);
      return "shared";
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return "cancelled";
    }
  }
  try {
    await navigator.clipboard.writeText(copyText);
    return "copied";
  } catch {
    return "manual";
  }
}
