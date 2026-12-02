/**
 * Public beta config — edit these constants in this one file.
 *
 * FEEDBACK_URL: paste the Google Form link (https://forms.gle/… or
 * https://docs.google.com/forms/…). Leave empty to keep "Send feedback" hidden.
 */
export const FEEDBACK_URL = '';

/** App root with a trailing slash. Works on the domain root or under /musicvideoapp/. */
export const APP_BASE = new URL('../', import.meta.url).href;

/** Show the footer feedback link only when FEEDBACK_URL is set. */
export function applyFeedbackLink(doc = document) {
  const wrap = doc.getElementById('feedback-wrap');
  const a = doc.getElementById('feedback-link');
  if (!wrap || !a) return;
  const url = String(FEEDBACK_URL || '').trim();
  if (!url) {
    wrap.hidden = true;
    a.removeAttribute('href');
    return;
  }
  a.href = url;
  wrap.hidden = false;
}
