// 6面キューブの接続トポロジー（全12辺が双方向対称）
// 0:等活(Front), 1:黒縄(Top), 2:衆合(Right), 3:叫喚(Left), 4:焦熱(Bottom), 5:阿鼻(Back)

export const CUBE_TOPOLOGY = {
  0: {
    N: { face: 1, edge: 'S' },
    E: { face: 2, edge: 'W' },
    S: { face: 4, edge: 'N' },
    W: { face: 3, edge: 'E' },
  },
  1: {
    N: { face: 5, edge: 'N' },
    E: { face: 2, edge: 'N' },
    S: { face: 0, edge: 'N' },
    W: { face: 3, edge: 'N' },
  },
  2: {
    N: { face: 1, edge: 'E' },
    E: { face: 5, edge: 'W' },
    S: { face: 4, edge: 'E' },
    W: { face: 0, edge: 'E' },
  },
  3: {
    N: { face: 1, edge: 'W' },
    E: { face: 0, edge: 'W' },
    S: { face: 4, edge: 'W' },
    W: { face: 5, edge: 'E' },
  },
  4: {
    N: { face: 0, edge: 'S' },
    E: { face: 2, edge: 'S' },
    S: { face: 5, edge: 'S' },
    W: { face: 3, edge: 'S' },
  },
  5: {
    N: { face: 1, edge: 'N' },
    E: { face: 3, edge: 'W' },
    S: { face: 4, edge: 'S' },
    W: { face: 2, edge: 'E' },
  },
};

export function getEdgePortalInnerCell(edge, coord, size) {
  switch (edge) {
    case 'N':
      return { x: coord, y: 1 };
    case 'S':
      return { x: coord, y: size - 2 };
    case 'W':
      return { x: 1, y: coord };
    case 'E':
      return { x: size - 2, y: coord };
    default:
      return { x: 1, y: 1 };
  }
}

export function getEdgePortalBorderCell(edge, coord, size) {
  switch (edge) {
    case 'N':
      return { x: coord, y: 0 };
    case 'S':
      return { x: coord, y: size - 1 };
    case 'W':
      return { x: 0, y: coord };
    case 'E':
      return { x: size - 1, y: coord };
    default:
      return { x: 0, y: 0 };
  }
}

export function getInwardVector(edge) {
  switch (edge) {
    case 'N': return { dx: 0, dy: 1 };
    case 'S': return { dx: 0, dy: -1 };
    case 'W': return { dx: 1, dy: 0 };
    case 'E': return { dx: -1, dy: 0 };
    default: return { dx: 0, dy: 0 };
  }
}
