// Integer Buffer accessors on an untyped receiver at the edges: the accepted case takes a short path, every other case the validating one.
const boxes = [Buffer.alloc(16), 'x']
const b = boxes[0]

function show(fn) {
  try {
    console.log(fn())
  } catch (e) {
    console.log(e.name, e.code, e.message)
  }
}

const fixed = [
  ['UInt8', 1, false],
  ['Int8', 1, true],
  ['UInt16LE', 2, false],
  ['UInt16BE', 2, false],
  ['Int16LE', 2, true],
  ['Int16BE', 2, true],
  ['UInt32LE', 4, false],
  ['UInt32BE', 4, false],
  ['Int32LE', 4, true],
  ['Int32BE', 4, true]
]

function edges(width, sign) {
  const span = 2 ** (8 * width)
  return sign ? [-span / 2, -1, 0, 1, span / 2 - 1, -span / 2 - 1, span / 2] : [0, 1, span - 1, -1, span]
}

for (const [name, width, sign] of fixed) {
  const write = 'write' + name
  const read = 'read' + name
  for (const v of edges(width, sign).concat([NaN, 1.9, -0])) {
    show(() => [name, v, b[write](v, 3), b[read](3), b.toString('hex', 2, 9)].join(' '))
  }
  show(() => b[write](1, 16 - width))
  show(() => b[read](16 - width))
  for (const off of [17 - width, 16, -1, 0.5, NaN, '2']) {
    show(() => b[write](1, off))
    show(() => b[read](off))
  }
  show(() => b[write]('7', 0) + ' ' + b[read](0))
  show(() => b[write](1))
}

for (let n = 1; n <= 6; n++) {
  for (const sign of [false, true]) {
    const write = sign ? 'writeInt' : 'writeUInt'
    const read = sign ? 'readInt' : 'readUInt'
    for (const end of ['LE', 'BE']) {
      for (const v of edges(n, sign)) {
        show(() => [n, end, v, b[write + end](v, 2, n), b[read + end](2, n), b.toString('hex', 1, 9)].join(' '))
      }
      show(() => b[write + end](1, 17 - n, n))
      show(() => b[read + end](17 - n, n))
    }
  }
}

for (const n of [0, 7, 1.5, NaN, '2']) {
  show(() => b.writeUIntLE(1, 0, n))
  show(() => b.readUIntLE(0, n))
}

const small = Buffer.alloc(1)
for (const s of [small, Buffer.alloc(0)]) {
  show(() => s.writeUInt32LE(1, 0))
  show(() => s.readUInt16LE(0))
}
const view = Buffer.alloc(8).subarray(2, 6)
show(() => [view.writeUInt32BE(0x01020304, 0), view.readUInt32BE(0), view.toString('hex')].join(' '))
show(() => view.writeUInt8(1, 4))
