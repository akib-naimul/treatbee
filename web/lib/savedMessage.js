// One message from the page that saves something to the page that opens after it. It is only in
// the memory of this tab: never in the address, and gone after a reload.
let message = "";

export function setSavedMessage(text) {
  message = text;
}

export const getSavedMessage = () => message;
