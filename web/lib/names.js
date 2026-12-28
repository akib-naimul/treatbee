// Small functions for the names of people. The server has the same rules.
const MAX_LENGTH = 40;

// "accent" means: "Rafi" is the same as "rafi", but "Rafi" is not the same as "Rafí".
const collator = new Intl.Collator("en", { sensitivity: "accent" });
const isSameName = (a, b) => collator.compare(a, b) === 0;

// "Rafi,  Sadia   Khan" -> ["Rafi", "Sadia Khan"]
export function splitNames(text) {
  return text
    .split(",")
    .map((name) => name.trim().replace(/\s+/g, " "))
    .filter((name) => name !== "");
}

// What is wrong with this new name? Gives back a message, or "" if the name is fine.
export function checkName(name, otherNames) {
  if (name.length > MAX_LENGTH) {
    return `A person's name can have at most ${MAX_LENGTH} characters.`;
  }
  if (otherNames.some((other) => isSameName(name, other))) {
    return `${name} is already in this group. Try a small change, like ${name} K.`;
  }
  return "";
}

// The first letter, for the circles. One letter can be many characters in JavaScript,
// for example "নু" or an emoji. Intl.Segmenter knows where a letter ends.
export function firstLetter(name) {
  const text = name.trim();
  if (!Intl.Segmenter) return ([...text][0] || "").toUpperCase(); // old browsers
  const [first] = new Intl.Segmenter().segment(text);
  return first ? first.segment.toUpperCase() : "";
}
