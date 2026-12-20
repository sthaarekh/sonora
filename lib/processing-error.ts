export function processingError(error: unknown, youtube?: string) {
  const reason = String(error);
  if (youtube && /sign in to confirm|sign in to verify/i.test(reason))
    return "YouTube requires sign-in for this request. Open it on YouTube or choose another recording.";
  if (youtube && /HTTP Error 403|Forbidden/i.test(reason))
    return "YouTube refused this request (403). Try again later or choose another recording.";
  if (youtube && /HTTP Error 429|too many requests/i.test(reason))
    return "YouTube is limiting requests. Wait a few minutes before trying again.";
  if (
    /sign in|private video|restricted video|unavailable video|members.only|video unavailable/i.test(
      reason,
    )
  )
    return "This recording isn’t available for public playback. Try another result.";
  if (/too large|over four hours|invalid duration/i.test(reason))
    return "Choose a recording under 4 hours and 512 MB.";
  if (/timeout|timed out/i.test(reason))
    return "Processing timed out. Try again or choose a shorter recording.";
  return youtube
    ? "Couldn’t prepare this recording. Retry or choose another result."
    : "Processing failed. Try a smaller file or another format.";
}
