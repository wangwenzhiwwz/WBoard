export type NodeColor =
  | 'purple'
  | 'blue'
  | 'teal'
  | 'green'
  | 'amber'
  | 'rose'
  | 'indigo'
  | 'slate';

export type StickyColor =
  | 'yellow'
  | 'pink'
  | 'blue'
  | 'green'
  | 'purple'
  | 'orange';

export interface MediaAttachment {
  id: string;
  kind: 'image' | 'video';
  url: string;
  youtubeId?: string | null;
  title?: string;
}

export interface BaseBoardItem {
  id: string;
  x: number;
  y: number;
  width: number;
  height?: number;
}

export type NodeShape = 'rounded' | 'capsule' | 'square';

export type NodePriority = 'high' | 'medium' | 'low';

export type MindMapTheme = 'default' | 'business' | 'fresh' | 'dark';

export interface MindMapNodeItem extends BaseBoardItem {
  type: 'mindmap';
  parentId: string | null;
  text: string;
  color: NodeColor;
  collapsed?: boolean;
  direction?: 'left' | 'right';
  media?: MediaAttachment[];
  /** A hyperlink opened in a new tab when the node is clicked (while not editing). */
  link?: string;
  /** A short emoji shown before the node text, e.g. `🚀`. */
  emoji?: string;
  /** Long-form note shown in a tooltip / popover. */
  note?: string;
  /** Free-form labels rendered as small chips under the text. */
  tags?: string[];
  /** Visual priority marker. */
  priority?: NodePriority;
  /** Per-node font size multiplier (px). */
  fontSize?: number;
  /** Per-node font weight. */
  bold?: boolean;
  /** Per-node shape override. */
  shape?: NodeShape;
  /** Per-node background color (hex). Overrides the theme color background. */
  bgColor?: string;
  /** Per-node border color (hex). */
  borderColor?: string;
}

export interface StickyNoteItem extends BaseBoardItem {
  type: 'sticky';
  height: number;
  text: string;
  color: StickyColor;
  author?: string;
  showAuthor?: boolean;
  fontSize?: 'auto' | 'sm' | 'md' | 'lg';
  align?: 'left' | 'center';
  bold?: boolean;
  italic?: boolean;
  /** Underline styling for the note body. */
  underline?: boolean;
  /** Optional short title shown above the body, rendered bold. */
  title?: string;
  /** Free-form labels rendered as small chips. */
  tags?: string[];
  /** Whether the note is favorited (shown with a star badge). */
  starred?: boolean;
  /** Whether the note is pinned (highlighted border). */
  pinned?: boolean;
  votes?: number;
}

export interface TextItem extends BaseBoardItem {
  type: 'text';
  text: string;
  fontSize: 'sm' | 'md' | 'lg' | 'xl';
  bold?: boolean;
  italic?: boolean;
  align?: 'left' | 'center' | 'right';
  hasBg?: boolean;
  isCode?: boolean;
  color: string;
}

export interface ImageCrop {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ImageItem extends BaseBoardItem {
  type: 'image';
  height: number;
  url: string;
  caption?: string;
  crop?: ImageCrop;
}

export interface VideoItem extends BaseBoardItem {
  type: 'video';
  height: number;
  url: string;
  youtubeId?: string | null;
  title?: string;
}

/**
 * A bookmark card: an external web page that opens in a new tab. Kept separate
 * from `video` because a plain page has no player, and separate from `text`
 * because it must stay clickable and survive export as a real link.
 */
export interface LinkItem extends BaseBoardItem {
  type: 'link';
  height: number;
  url: string;
  title?: string;
  description?: string;
  /** Display form of the host, e.g. `figma.com`. */
  siteName?: string;
}

export type ListStyleType = 'checklist' | 'bullet' | 'numbered';

export type ListCardColor = 'slate' | 'purple' | 'blue' | 'green' | 'amber' | 'rose';

export interface ListEntry {
  id: string;
  text: string;
  checked?: boolean;
}

export interface ListItem extends BaseBoardItem {
  type: 'list';
  title: string;
  listType: ListStyleType;
  color?: ListCardColor;
  entries: ListEntry[];
}

export interface TableItem extends BaseBoardItem {
  type: 'table';
  title?: string;
  color?: ListCardColor;
  hasHeaderRow?: boolean;
  striped?: boolean;
  rows: string[][];
  colWidths?: number[];
}

export type FlowShape =
  | 'rounded'
  | 'rect'
  | 'pill'
  | 'diamond'
  | 'parallelogram'
  | 'database'
  | 'circle';

export interface FlowItem extends BaseBoardItem {
  type: 'flow';
  height: number;
  shape: FlowShape;
  text: string;
  color: NodeColor;
  filled?: boolean;
}

export interface CodeBlockItem extends BaseBoardItem {
  type: 'code';
  code: string;
  language: string;
  title?: string;
  showLineNumbers?: boolean;
  wrapLines?: boolean;
}

export type BoardItem =
  | MindMapNodeItem
  | StickyNoteItem
  | TextItem
  | ListItem
  | TableItem
  | FlowItem
  | CodeBlockItem
  | ImageItem
  | VideoItem
  | LinkItem;

export interface Connector {
  id: string;
  fromId: string;
  toId: string;
  label?: string;
  color?: string;
  style?: 'solid' | 'dashed';
  routing?: 'curve' | 'orthogonal' | 'straight';
}

export interface Viewport {
  x: number;
  y: number;
  zoom: number;
}

export interface Board {
  id: string;
  title: string;
  description?: string;
  folder?: string;
  starred: boolean;
  trashed?: boolean;
  category: 'mindmap' | 'whiteboard' | 'hybrid';
  createdAt: number;
  updatedAt: number;
  viewport: Viewport;
  items: BoardItem[];
  connectors: Connector[];
  /** Whole-board mind map theme applied to nodes that don't override locally. */
  mindmapTheme?: MindMapTheme;
  /** Global branch line style: solid curve, dashed, right-angle (折线), or straight. */
  branchStyle?: 'curve' | 'dashed' | 'elbow' | 'straight';
  /** Global branch line width (px). */
  branchWidth?: number;
}

export interface BoardTemplate {
  id: string;
  title: string;
  description: string;
  accent: string;
  createdAt: number;
  updatedAt: number;
  viewport: Viewport;
  items: BoardItem[];
  connectors: Connector[];
}

export type ToolType =
  | 'select'
  | 'hand'
  | 'mindmap'
  | 'sticky'
  | 'list'
  | 'table'
  | 'flow'
  | 'code'
  | 'text'
  | 'image'
  | 'video'
  | 'link'
  | 'connector';
