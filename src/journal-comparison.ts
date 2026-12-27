// Line anchors keep two unrelated edits apart. Within a changed passage,
// trim the common characters, including whole surrogate pairs. Ranges use
// string offsets and never alter the Markdown sent to a restore.
type Span = [number, number];
export type PassageChange = { current: Span; backup: Span };

function narrow(a: string, b: string, fromA: number, toA: number, fromB: number, toB: number): PassageChange {
  while (fromA < toA && fromB < toB && a.codePointAt(fromA) === b.codePointAt(fromB)) {
    const step = a.codePointAt(fromA) > 0xffff ? 2 : 1;
    fromA += step;
    fromB += step;
  }
  while (fromA < toA && fromB < toB && a[toA-1] === b[toB-1]) { toA--; toB--; }
  if (/[\uDC00-\uDFFF]/.test(a.charAt(toA))) { toA++; toB++; }
  return { current: [fromA, toA], backup: [fromB, toB] };
}

export function passageChanges(a: string, b: string): PassageChange[] {
  if (a === b) return [];
  const lines = (value: string) => value.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const x = lines(a), y = lines(b);
  // Bound the comparison on very long transcripts. Still show both full
  // texts and the exact first and last difference if the matrix is too big.
  const m = x.length, n = y.length;
  if (!m || !n || (m+1)*(n+1) > 200_000 || m+n > 3000) return [narrow(a,b,0,a.length,0,b.length)];
  const lengths = Array.from({length:m+1},()=>new Uint16Array(n+1));
  for (let i=m-1; i>=0; i--) {
    for (let j=n-1; j>=0; j--) {
      lengths[i][j] = x[i] === y[j] ? 1 + lengths[i+1][j+1] : Math.max(lengths[i+1][j],lengths[i][j+1]);
    }
  }
  const changes: PassageChange[] = [];
  let i=0, j=0, left=0, right=0;
  while (i<m || j<n) {
    if (i<m && j<n && x[i]===y[j]) {
      left += x[i++].length;
      right += y[j++].length;
      continue;
    }
    const startA=left, startB=right;
    while ((i<m || j<n) && (i===m || j===n || x[i]!==y[j])) {
      if (j===n || i<m && lengths[i+1][j] >= lengths[i][j+1]) left += x[i++].length;
      else right += y[j++].length;
    }
    changes.push(narrow(a,b,startA,left,startB,right));
  }
  return changes;
}
