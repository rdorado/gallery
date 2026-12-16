/**
 * Future-ready extensible domain interfaces for vector trees,
 * node-based processing graphs, and desktop plugin lifecycle.
 */

export interface VectorNode {
  id: string;
  name: string;
  kind: 'group' | 'path' | 'shape' | 'layer';
  visible: boolean;
  locked: boolean;
  children?: VectorNode[];
}

export interface ProcessingGraphNode {
  id: string;
  type: string;
  label: string;
  params: Record<string, unknown>;
  position: { x: number; y: number };
}

export interface ProcessingGraphEdge {
  id: string;
  sourceNodeId: string;
  sourcePort: string;
  targetNodeId: string;
  targetPort: string;
}

export interface ProcessingGraph {
  id: string;
  name: string;
  nodes: ProcessingGraphNode[];
  edges: ProcessingGraphEdge[];
  dirty: boolean;
}

export interface PluginManifest {
  id: string;
  name: string;
  version: string;
  description: string;
  enabled: boolean;
  capabilities: Array<'image-filter' | 'exporter' | 'vector-tool' | 'python-node'>;
}
