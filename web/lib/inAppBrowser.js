// Small browsers inside other apps. Google sign-in does not work there.
// FBAN, FBAV and FB_IAB: Facebook and Messenger. "; wv)": any Android app with a web view.
const IN_APP = /FBAN|FBAV|FB_IAB|Instagram|LinkedInApp|; wv\)/;

export function isInAppBrowser(userAgent) {
  return IN_APP.test(userAgent || "");
}
