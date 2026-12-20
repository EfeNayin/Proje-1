// Same alphabet and NFC normalization as the API. Preserve Turkish spelling:
// default JS lowercasing of İ adds a combining dot, and Işık would become işık.
export const USERNAME_MIN = 3;
export const cleanUsername = (raw: string) => raw.trim().normalize("NFC");

export function signupUsername(raw: string): string {
  const name = cleanUsername(raw);
  return /[çÇğĞıİöÖşŞüÜ]/.test(name) ? name : name.toLowerCase();
}

export function usernameError(raw: string): string | null {
  const name = cleanUsername(raw);
  if (name.length < USERNAME_MIN) return "Username must be at least 3 characters.";
  if (name.length > 50) return "Username must be at most 50 characters.";
  if (!/^[a-zA-Z0-9_çÇğĞıİöÖşŞüÜ]+$/.test(name)) {
    return "Username can only contain letters, numbers and underscores.";
  }
  return null;
}
