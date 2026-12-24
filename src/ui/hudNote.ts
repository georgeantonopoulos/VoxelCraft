/** How long a passing note above the hotbar stays: long enough to read. */
export const noteSeconds = (text: string): number => 2.2 + text.length * 0.035;
