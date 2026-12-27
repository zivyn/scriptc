// Integer Buffer accessors on an untyped receiver at the edges: the accepted case takes a short path, every other case the validating one.
function show(fn) {
  try {
    console.log(fn())
  } catch (e) {
    console.log(e.name, e.code, e.message)
  }
}

const fixed = [
  ['UInt8', 1, false, (b, v, at) => b.writeUInt8(v, at), (b, at) => b.readUInt8(at)],
  ['Int8', 1, true, (b, v, at) => b.writeInt8(v, at), (b, at) => b.readInt8(at)],
  ['UInt16LE', 2, false, (b, v, at) => b.writeUInt16LE(v, at), (b, at) => b.readUInt16LE(at)],
  ['UInt16BE', 2, false, (b, v, at) => b.writeUInt16BE(v, at), (b, at) => b.readUInt16BE(at)],
  ['Int16LE', 2, true, (b, v, at) => b.writeInt16LE(v, at), (b, at) => b.readInt16LE(at)],
  ['Int16BE', 2, true, (b, v, at) => b.writeInt16BE(v, at), (b, at) => b.readInt16BE(at)],
  ['UInt32LE', 4, false, (b, v, at) => b.writeUInt32LE(v, at), (b, at) => b.readUInt32LE(at)],
  ['UInt32BE', 4, false, (b, v, at) => b.writeUInt32BE(v, at), (b, at) => b.readUInt32BE(at)],
  ['Int32LE', 4, true, (b, v, at) => b.writeInt32LE(v, at), (b, at) => b.readInt32LE(at)],
  ['Int32BE', 4, true, (b, v, at) => b.writeInt32BE(v, at), (b, at) => b.readInt32BE(at)]
]

function edges(width, sign) {
  const span = 2 ** (8 * width)
  return sign ? [-span / 2, -1, 0, 1, span / 2 - 1, -span / 2 - 1, span / 2] : [0, 1, span - 1, -1, span]
}

function fixedEdges(b) {
  for (const [name, width, sign, write, read] of fixed) {
    for (const v of edges(width, sign).concat([NaN, 1.9, -0])) {
      show(() => [name, v, write(b, v, 3), read(b, 3), b.toString('hex', 2, 9)].join(' '))
    }
    show(() => write(b, 1, 16 - width))
    show(() => read(b, 16 - width))
    for (const off of [17 - width, 16, -1, 0.5, NaN, '2']) {
      show(() => write(b, 1, off))
      show(() => read(b, off))
    }
    show(() => write(b, '7', 0) + ' ' + read(b, 0))
  }
}

const variable = [
  ['UIntLE', false, (b, v, at, n) => b.writeUIntLE(v, at, n), (b, at, n) => b.readUIntLE(at, n)],
  ['UIntBE', false, (b, v, at, n) => b.writeUIntBE(v, at, n), (b, at, n) => b.readUIntBE(at, n)],
  ['IntLE', true, (b, v, at, n) => b.writeIntLE(v, at, n), (b, at, n) => b.readIntLE(at, n)],
  ['IntBE', true, (b, v, at, n) => b.writeIntBE(v, at, n), (b, at, n) => b.readIntBE(at, n)]
]

function variableEdges(b) {
  for (let n = 1; n <= 6; n++) {
    for (const [name, sign, write, read] of variable) {
      for (const v of edges(n, sign)) {
        show(() => [n, name, v, write(b, v, 2, n), read(b, 2, n), b.toString('hex', 1, 9)].join(' '))
      }
      show(() => write(b, 1, 17 - n, n))
      show(() => read(b, 17 - n, n))
    }
  }
  for (const n of [0, 7, 1.5, NaN, '2']) {
    show(() => b.writeUIntLE(1, 0, n))
    show(() => b.readUIntLE(0, n))
  }
}

function short(s) {
  show(() => s.writeUInt32LE(1, 0))
  show(() => s.readUInt16LE(0))
}

function view(v) {
  show(() => [v.writeUInt32BE(0x01020304, 0), v.readUInt32BE(0), v.toString('hex')].join(' '))
  show(() => v.writeUInt8(1, 4))
  show(() => v.writeUInt8(1))
  show(() => v.readUInt8())
}

const boxes = [Buffer.alloc(16), Buffer.alloc(1), Buffer.alloc(0), Buffer.alloc(8).subarray(2, 6), 'x']
fixedEdges(boxes[0])
variableEdges(boxes[0])
short(boxes[1])
short(boxes[2])
view(boxes[3])
