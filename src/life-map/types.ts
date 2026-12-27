export type AtlasKind = "person" | "place" | "theme";

export interface AtlasNode {
  id: string;
  name: string;
  kind: AtlasKind;
  count: number;
  art: string;
  level: number;
  first: string;
}

export interface AtlasEdge {
  a: string;
  b: string;
  count: number;
}

export interface AtlasGraph {
  nodes: Map<string, AtlasNode>;
  edges: AtlasEdge[];
}
