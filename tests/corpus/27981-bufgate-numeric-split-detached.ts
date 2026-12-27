// The split numeric accessors on a Buffer whose ArrayBuffer was transferred away, with the own-name gate open.
const open: any = {};
Object.assign(open, JSON.parse('{"a":1}'));
console.log(open.a);

const ab = new ArrayBuffer(8);
const b = Buffer.from(ab);
b.writeUInt16BE(513, 0);
console.log(b.readUInt16BE(0));
const moved = ab.transfer();
console.log(moved.byteLength, b.length);
for (const f of [() => b.readUInt16BE(0), () => b.writeUInt16BE(1, 0)]) {
  try {
    console.log(f());
  } catch (e) {
    console.log((e as { code?: string }).code, (e as Error).message);
  }
}
