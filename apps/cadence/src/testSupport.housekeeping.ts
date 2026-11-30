import { ScrollToPlace, ScrollToTop, StopPlayback } from "./commands";
import { Message } from "./model";

/**
 * Answers for the Commands that only tidy up (scroll to the top, stop the sound), which most
 * screen changes ask for. A test names the ones it expects and lists the rest of its answers
 * after them.
 */
export const CompletedHousekeeping = {
  scrollToTop: [ScrollToTop, Message.CompletedScroll()] as const,
  scrollToPlace: [ScrollToPlace, Message.CompletedScroll()] as const,
  stopPlayback: [StopPlayback, Message.CompletedStopPlayback()] as const,
};
