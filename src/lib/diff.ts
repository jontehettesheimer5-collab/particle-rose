export function diffSides(patch: string) {
  const before: string[] = [],
    after: string[] = [];
  let hunk = false;
  for (const line of patch.split("\n")) {
    if (line.startsWith("@@")) {
      hunk = true;
      continue;
    }
    if (!hunk || line.startsWith("\\")) continue;
    if (line.startsWith("-")) before.push(line.slice(1));
    else if (line.startsWith("+")) after.push(line.slice(1));
    else if (line.startsWith(" ")) {
      before.push(line.slice(1));
      after.push(line.slice(1));
    }
  }
  return { before: before.join("\n"), after: after.join("\n") };
}
