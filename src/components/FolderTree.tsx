import React, { useState, useRef, useMemo } from "react";
import {
  Folder,
  FolderOpen,
  FolderPlus,
  ChevronRight,
  ChevronDown,
  Star,
  Image as ImageIcon,
  HardDrive,
  Tag,
  RotateCw,
  FolderTree as FolderTreeIcon,
  PanelLeftClose,
  Sparkles,
  Plus,
  Trash2,
  Library
} from "lucide-react";
import { ImageItem, Gallery } from "../types";

export interface FolderTreeNode {
  id: string; // unique full path key e.g. "Landscapes/Mountains"
  name: string; // display name e.g. "Mountains"
  fullPath: string; // full path for folder selection filter
  directCount: number; // images directly in this folder
  totalCount: number; // total images in this folder + subfolders
  children: FolderTreeNode[];
}

interface FolderTreeProps {
  currentFolder: string;
  onSelectFolder: (folder: string) => void;
  onRemoveFolder?: (folder: string) => void;
  folders: string[];
  allImages: ImageItem[];
  favoritesOnly: boolean;
  setFavoritesOnly: (val: boolean) => void;
  activeTag: string;
  setActiveTag: (tag: string) => void;
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  onLocalFolderScan?: (files: FileList) => void;

  // Custom Galleries Manager Props
  galleries?: Gallery[];
  selectedGalleryId?: string | null;
  onSelectGallery?: (id: string | null) => void;
  onCreateGallery?: (name: string) => void;
  onDeleteGallery?: (id: string) => void;
}

// Build hierarchical folder tree from allImages folder properties
function buildFolderTree(images: ImageItem[]): FolderTreeNode[] {
  const rootNodes: FolderTreeNode[] = [];
  const nodeMap = new Map<string, FolderTreeNode>();

  // Count direct images per folder string
  const directCounts = new Map<string, number>();
  images.forEach((img) => {
    const f = img.folder || "Main";
    directCounts.set(f, (directCounts.get(f) || 0) + 1);
  });

  // Collect all unique folder paths and their parent path segments
  const allFolderPaths = new Set<string>();
  directCounts.forEach((_, fPath) => {
    const parts = fPath.split("/").filter(Boolean);
    let acc = "";
    parts.forEach((p) => {
      acc = acc ? `${acc}/${p}` : p;
      allFolderPaths.add(acc);
    });
  });

  // Sort paths alphabetically
  const sortedPaths = Array.from(allFolderPaths).sort((a, b) => a.localeCompare(b));

  // Build tree nodes
  sortedPaths.forEach((pathStr) => {
    const parts = pathStr.split("/").filter(Boolean);
    const name = parts[parts.length - 1] || pathStr;
    const node: FolderTreeNode = {
      id: pathStr,
      name: name,
      fullPath: pathStr,
      directCount: directCounts.get(pathStr) || 0,
      totalCount: directCounts.get(pathStr) || 0,
      children: [],
    };
    nodeMap.set(pathStr, node);

    if (parts.length === 1) {
      rootNodes.push(node);
    } else {
      const parentPath = parts.slice(0, -1).join("/");
      const parentNode = nodeMap.get(parentPath);
      if (parentNode) {
        parentNode.children.push(node);
      } else {
        rootNodes.push(node);
      }
    }
  });

  // Compute total counts recursively (direct + subfolders)
  function computeTotalCount(node: FolderTreeNode): number {
    let sum = node.directCount;
    node.children.forEach((child) => {
      sum += computeTotalCount(child);
    });
    node.totalCount = sum;
    return sum;
  }

  rootNodes.forEach((r) => computeTotalCount(r));

  return rootNodes;
}

// Sub-component for individual recursive Tree Nodes
interface TreeNodeItemProps {
  node: FolderTreeNode;
  level: number;
  currentFolder: string;
  onSelectFolder: (path: string) => void;
  onRemoveFolder?: (path: string) => void;
  favoritesOnly: boolean;
  activeTag: string;
  expandedMap: Record<string, boolean>;
  toggleExpand: (id: string) => void;
}

const TreeNodeItem: React.FC<TreeNodeItemProps> = ({
  node,
  level,
  currentFolder,
  onSelectFolder,
  onRemoveFolder,
  favoritesOnly,
  activeTag,
  expandedMap,
  toggleExpand,
}) => {
  const hasChildren = node.children.length > 0;
  // Default to expanded for clear visibility
  const isExpanded = expandedMap[node.id] !== false;
  const isSelected = currentFolder === node.fullPath && !favoritesOnly && !activeTag;

  return (
    <div className="select-none">
      <div
        className={`group flex items-center justify-between py-1 px-1.5 my-0.5 rounded cursor-pointer text-xs transition-colors ${
          isSelected
            ? "bg-indigo-600 text-white font-medium shadow-xs dark:bg-[#37373d] dark:text-slate-100"
            : "hover:bg-slate-200/80 dark:hover:bg-[#2a2d2e] text-slate-700 dark:text-slate-300"
        }`}
        style={{ paddingLeft: `${Math.max(6, level * 12 + 6)}px` }}
        onClick={(e) => {
          e.stopPropagation();
          onSelectFolder(node.fullPath);
          if (hasChildren && !isExpanded) {
            toggleExpand(node.id);
          }
        }}
      >
        <div className="flex items-center gap-1.5 truncate pr-1 min-w-0">
          {/* Chevron expand/collapse toggle */}
          {hasChildren ? (
            <button
              onClick={(e) => {
                e.stopPropagation();
                toggleExpand(node.id);
              }}
              className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 text-slate-400 dark:text-slate-400 shrink-0"
              title={isExpanded ? "Collapse Subfolders" : "Expand Subfolders"}
            >
              {isExpanded ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5" />
              )}
            </button>
          ) : (
            <span className="w-3.5 shrink-0" />
          )}

          {/* Folder Icon */}
          {isSelected || isExpanded ? (
            <FolderOpen
              className={`w-3.5 h-3.5 shrink-0 ${
                isSelected ? "text-amber-200 dark:text-amber-400" : "text-amber-500"
              }`}
            />
          ) : (
            <Folder
              className={`w-3.5 h-3.5 shrink-0 ${
                isSelected ? "text-amber-200 dark:text-amber-400" : "text-amber-500"
              }`}
            />
          )}

          {/* Folder Label */}
          <span className="truncate text-[12px]">{node.name}</span>
        </div>

        {/* Image count badge & Remove Folder Action */}
        <div className="flex items-center gap-1 shrink-0 font-mono text-[10px]">
          <span
            className={`px-1.5 py-0.2 rounded-full ${
              isSelected
                ? "bg-white/20 text-white"
                : "bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400"
            }`}
            title={`${node.directCount} direct image${node.directCount === 1 ? "" : "s"}${
              hasChildren ? ` (${node.totalCount} including subfolders)` : ""
            }`}
          >
            {node.directCount}
          </span>

          {onRemoveFolder && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onRemoveFolder(node.fullPath);
              }}
              className={`p-0.5 rounded opacity-0 group-hover:opacity-100 transition-opacity hover:bg-red-500/20 hover:text-red-500 ${
                isSelected ? "text-white/80 hover:text-red-200" : "text-slate-400"
              }`}
              title={`Remove folder "${node.name}"`}
            >
              <Trash2 className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Render Subfolders if expanded */}
      {hasChildren && isExpanded && (
        <div className="relative border-l border-slate-200/80 dark:border-slate-800/80 ml-3.5">
          {node.children.map((child) => (
            <TreeNodeItem
              key={child.id}
              node={child}
              level={level + 1}
              currentFolder={currentFolder}
              onSelectFolder={onSelectFolder}
              onRemoveFolder={onRemoveFolder}
              favoritesOnly={favoritesOnly}
              activeTag={activeTag}
              expandedMap={expandedMap}
              toggleExpand={toggleExpand}
            />
          ))}
        </div>
      )}
    </div>
  );
};

export const FolderTree: React.FC<FolderTreeProps> = ({
  currentFolder,
  onSelectFolder,
  onRemoveFolder,
  allImages,
  favoritesOnly,
  setFavoritesOnly,
  activeTag,
  setActiveTag,
  isCollapsed,
  onToggleCollapse,
  onLocalFolderScan,
  galleries = [],
  selectedGalleryId = null,
  onSelectGallery,
  onCreateGallery,
  onDeleteGallery,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Gallery Creation State
  const [isCreatingGallery, setIsCreatingGallery] = useState<boolean>(false);
  const [newGalleryName, setNewGalleryName] = useState<string>("");

  const handleCreateGallerySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (newGalleryName.trim() && onCreateGallery) {
      onCreateGallery(newGalleryName.trim());
      setNewGalleryName("");
      setIsCreatingGallery(false);
    }
  };

  // Accordion section collapse state
  const [foldersSectionOpen, setFoldersSectionOpen] = useState<boolean>(true);
  const [quickAccessSectionOpen, setQuickAccessSectionOpen] = useState<boolean>(true);
  const [tagsSectionOpen, setTagsSectionOpen] = useState<boolean>(true);

  // Folder node expand/collapse state map
  const [expandedNodes, setExpandedNodes] = useState<Record<string, boolean>>({});

  const toggleExpandNode = (id: string) => {
    setExpandedNodes((prev) => ({
      ...prev,
      [id]: prev[id] === false ? true : false,
    }));
  };

  const collapseAllNodes = () => {
    const newMap: Record<string, boolean> = {};
    const rootNodes = buildFolderTree(allImages);
    function markCollapsed(nodes: FolderTreeNode[]) {
      nodes.forEach((n) => {
        newMap[n.id] = false;
        if (n.children.length > 0) markCollapsed(n.children);
      });
    }
    markCollapsed(rootNodes);
    setExpandedNodes(newMap);
  };

  const handleFolderInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0 && onLocalFolderScan) {
      onLocalFolderScan(e.target.files);
    }
  };

  // Build tree from allImages
  const folderTreeRoots = useMemo(() => buildFolderTree(allImages), [allImages]);

  const favoriteCount = useMemo(
    () => allImages.filter((img) => img.favorite).length,
    [allImages]
  );

  const allTags = useMemo(
    () => Array.from(new Set(allImages.flatMap((img) => img.tags || []))),
    [allImages]
  );

  // Slim collapsed view
  if (isCollapsed) {
    return (
      <div className="w-12 bg-slate-100 dark:bg-[#1e1e1e] border-r border-slate-200 dark:border-slate-800 flex flex-col items-center py-2.5 gap-2.5 shrink-0 select-none">
        <button
          onClick={onToggleCollapse}
          className="p-2 rounded hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 transition-colors"
          title="Expand Explorer Sidebar"
        >
          <FolderOpen className="w-4 h-4 text-amber-500" />
        </button>

        <button
          onClick={() => fileInputRef.current?.click()}
          className="p-2 rounded hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 transition-colors"
          title="Open Local Folder"
        >
          <FolderPlus className="w-4 h-4 text-indigo-500" />
        </button>

        <input
          type="file"
          ref={fileInputRef}
          onChange={handleFolderInput}
          // @ts-ignore
          webkitdirectory=""
          directory=""
          multiple
          className="hidden"
        />

        <div className="w-6 h-px bg-slate-200 dark:bg-slate-800 my-1" />

        <button
          onClick={() => {
            setFavoritesOnly(false);
            setActiveTag("");
            onSelectFolder("ALL");
          }}
          className={`p-2 rounded transition-colors ${
            currentFolder === "ALL" && !favoritesOnly && !activeTag
              ? "bg-indigo-600 text-white"
              : "text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800"
          }`}
          title="All Images"
        >
          <ImageIcon className="w-4 h-4" />
        </button>

        <button
          onClick={() => {
            setFavoritesOnly(!favoritesOnly);
            setActiveTag("");
          }}
          className={`p-2 rounded transition-colors ${
            favoritesOnly
              ? "bg-amber-500/20 text-amber-600 dark:text-amber-400"
              : "text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800"
          }`}
          title="Favorites"
        >
          <Star className="w-4 h-4" />
        </button>
      </div>
    );
  }

  return (
    <aside className="w-64 bg-slate-100/90 dark:bg-[#1e1e1e] border-r border-slate-200 dark:border border-slate-800/80 flex flex-col h-full select-none text-xs text-slate-700 dark:text-slate-300 shrink-0 transition-all font-sans">
      {/* Hidden File Input for Folder Selection */}
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFolderInput}
        // @ts-ignore
        webkitdirectory=""
        directory=""
        multiple
        className="hidden"
      />

      {/* VS Code Style Explorer Header Bar */}
      <div className="px-3 h-9 flex items-center justify-between border-b border-slate-200/80 dark:border-slate-800/80 text-[11px] font-semibold tracking-wider text-slate-500 dark:text-slate-400 uppercase bg-slate-200/50 dark:bg-[#252526]">
        <div className="flex items-center gap-1.5">
          <HardDrive className="w-3.5 h-3.5 text-indigo-500" />
          <span>Explorer</span>
        </div>

        {/* Right Header Action Icons */}
        <div className="flex items-center gap-1 text-slate-500 dark:text-slate-400">
          <button
            onClick={() => fileInputRef.current?.click()}
            className="p-1 rounded hover:bg-slate-300/60 dark:hover:bg-slate-700/60 transition-colors"
            title="Open / Add Folder to Explorer"
          >
            <FolderPlus className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={collapseAllNodes}
            className="p-1 rounded hover:bg-slate-300/60 dark:hover:bg-slate-700/60 transition-colors"
            title="Collapse All Folders"
          >
            <FolderTreeIcon className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={onToggleCollapse}
            className="p-1 rounded hover:bg-slate-300/60 dark:hover:bg-slate-700/60 transition-colors"
            title="Collapse Sidebar"
          >
            <PanelLeftClose className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto custom-scrollbar p-1.5 space-y-2">
        {/* Section 1: FOLDERS & SUBFOLDERS TREE */}
        <div className="border-b border-slate-200/50 dark:border-slate-800/50 pb-2">
          <div
            onClick={() => setFoldersSectionOpen(!foldersSectionOpen)}
            className="flex items-center justify-between px-1.5 py-1 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 cursor-pointer hover:text-slate-800 dark:hover:text-slate-200 transition-colors"
          >
            <div className="flex items-center gap-1">
              {foldersSectionOpen ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5" />
              )}
              <span>Folders ({folderTreeRoots.length})</span>
            </div>

            <button
              onClick={(e) => {
                e.stopPropagation();
                fileInputRef.current?.click();
              }}
              className="text-[10px] lowercase text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-0.5"
              title="Add local folder"
            >
              <Plus className="w-3 h-3" />
              <span>add</span>
            </button>
          </div>

          {foldersSectionOpen && (
            <div className="mt-1">
              {folderTreeRoots.length === 0 ? (
                <div className="px-3 py-3 text-center text-slate-400 text-[11px] italic border border-dashed border-slate-300 dark:border-slate-800 rounded-md my-1">
                  <p>No folders added yet.</p>
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    className="mt-2 inline-flex items-center gap-1 px-2.5 py-1 bg-indigo-600 text-white rounded text-[11px] not-italic font-medium hover:bg-indigo-700 transition-colors"
                  >
                    <FolderPlus className="w-3 h-3" />
                    <span>Open Folder</span>
                  </button>
                </div>
              ) : (
                folderTreeRoots.map((rootNode) => (
                  <TreeNodeItem
                    key={rootNode.id}
                    node={rootNode}
                    level={0}
                    currentFolder={currentFolder}
                    onSelectFolder={(folderPath) => {
                      setFavoritesOnly(false);
                      setActiveTag("");
                      onSelectFolder(folderPath);
                    }}
                    onRemoveFolder={onRemoveFolder}
                    favoritesOnly={favoritesOnly}
                    activeTag={activeTag}
                    expandedMap={expandedNodes}
                    toggleExpand={toggleExpandNode}
                  />
                ))
              )}
            </div>
          )}
        </div>

        {/* Section 2: GALLERIES */}
        <div className="border-b border-slate-200/50 dark:border-slate-800/50 pb-2">
          <div
            className="flex items-center justify-between px-1.5 py-1 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400"
          >
            <div
              onClick={() => setQuickAccessSectionOpen(!quickAccessSectionOpen)}
              className="flex items-center gap-1 cursor-pointer hover:text-slate-800 dark:hover:text-slate-200 transition-colors flex-1"
            >
              {quickAccessSectionOpen ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5" />
              )}
              <span>Galleries ({galleries.length})</span>
            </div>

            {onCreateGallery && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setIsCreatingGallery(!isCreatingGallery);
                }}
                className="p-1 rounded text-indigo-500 hover:text-indigo-600 dark:hover:text-indigo-300 hover:bg-slate-200 dark:hover:bg-slate-800 transition-colors"
                title="Create New Gallery"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Inline New Gallery Input Form */}
          {isCreatingGallery && (
            <form onSubmit={handleCreateGallerySubmit} className="px-1 py-1.5 flex gap-1 items-center">
              <input
                type="text"
                value={newGalleryName}
                onChange={(e) => setNewGalleryName(e.target.value)}
                placeholder="Gallery name..."
                autoFocus
                className="flex-1 bg-white dark:bg-slate-900 border border-indigo-500/50 rounded px-2 py-0.5 text-xs focus:outline-none text-slate-800 dark:text-slate-200"
              />
              <button
                type="submit"
                className="px-2 py-0.5 bg-indigo-600 text-white rounded text-xs font-medium hover:bg-indigo-500"
              >
                Add
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsCreatingGallery(false);
                  setNewGalleryName("");
                }}
                className="px-1 text-slate-400 hover:text-slate-200 text-xs"
              >
                ✕
              </button>
            </form>
          )}

          {quickAccessSectionOpen && (
            <div className="mt-0.5 space-y-0.5">
              {/* All Images Node */}
              <div
                onClick={() => {
                  if (onSelectGallery) onSelectGallery(null);
                  setFavoritesOnly(false);
                  setActiveTag("");
                  onSelectFolder("ALL");
                }}
                className={`flex items-center justify-between py-1 px-2 rounded cursor-pointer text-xs transition-colors ${
                  currentFolder === "ALL" && !favoritesOnly && !activeTag && !selectedGalleryId
                    ? "bg-indigo-600 text-white font-medium shadow-xs dark:bg-[#37373d] dark:text-slate-100"
                    : "hover:bg-slate-200/80 dark:hover:bg-[#2a2d2e] text-slate-700 dark:text-slate-300"
                }`}
              >
                <div className="flex items-center gap-2">
                  <ImageIcon className="w-3.5 h-3.5 text-indigo-400" />
                  <span className="text-[12px]">All Images</span>
                </div>
                <span className="text-[10px] font-mono opacity-80">{allImages.length}</span>
              </div>

              {/* Favorites Node */}
              <div
                onClick={() => {
                  if (onSelectGallery) onSelectGallery(null);
                  setFavoritesOnly(true);
                  setActiveTag("");
                }}
                className={`flex items-center justify-between py-1 px-2 rounded cursor-pointer text-xs transition-colors ${
                  favoritesOnly && !selectedGalleryId
                    ? "bg-amber-500/20 text-amber-700 dark:text-amber-300 font-medium border border-amber-500/30"
                    : "hover:bg-slate-200/80 dark:hover:bg-[#2a2d2e] text-slate-700 dark:text-slate-300"
                }`}
              >
                <div className="flex items-center gap-2">
                  <Star
                    className={`w-3.5 h-3.5 ${
                      favoriteCount > 0 ? "fill-amber-400 text-amber-400" : "text-slate-400"
                    }`}
                  />
                  <span className="text-[12px]">Favorites</span>
                </div>
                <span className="text-[10px] font-mono opacity-80">{favoriteCount}</span>
              </div>

              {/* Custom Named Galleries */}
              {galleries.map((gal) => {
                const isSelected = selectedGalleryId === gal.id;
                return (
                  <div
                    key={gal.id}
                    onClick={() => {
                      setFavoritesOnly(false);
                      setActiveTag("");
                      if (onSelectGallery) onSelectGallery(gal.id);
                    }}
                    className={`group flex items-center justify-between py-1 px-2 rounded cursor-pointer text-xs transition-colors ${
                      isSelected
                        ? "bg-indigo-600 text-white font-medium shadow-xs dark:bg-[#37373d] dark:text-slate-100"
                        : "hover:bg-slate-200/80 dark:hover:bg-[#2a2d2e] text-slate-700 dark:text-slate-300"
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Library className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                      <span className="text-[12px] truncate">{gal.name}</span>
                    </div>

                    <div className="flex items-center gap-1 shrink-0 font-mono text-[10px]">
                      <span className="opacity-80 px-1.5 py-0.2 rounded-full bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                        {gal.imageIds.length}
                      </span>
                      {onDeleteGallery && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteGallery(gal.id);
                          }}
                          className="p-0.5 rounded opacity-0 group-hover:opacity-100 hover:bg-red-500/20 hover:text-red-400 transition-opacity"
                          title={`Delete gallery "${gal.name}"`}
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Section 3: CATEGORIES & TAGS */}
        {allTags.length > 0 && (
          <div>
            <div
              onClick={() => setTagsSectionOpen(!tagsSectionOpen)}
              className="flex items-center justify-between px-1.5 py-1 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 cursor-pointer hover:text-slate-800 dark:hover:text-slate-200 transition-colors"
            >
              <div className="flex items-center gap-1">
                {tagsSectionOpen ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5" />
                )}
                <span>Tags & Categories ({allTags.length})</span>
              </div>
            </div>

            {tagsSectionOpen && (
              <div className="mt-1 flex flex-wrap gap-1 px-1">
                {allTags.map((tag) => {
                  const isActive = activeTag === tag;
                  return (
                    <button
                      key={tag}
                      onClick={() => {
                        setFavoritesOnly(false);
                        setActiveTag(isActive ? "" : tag);
                      }}
                      className={`px-2 py-0.5 rounded text-[11px] flex items-center gap-1 transition-all ${
                        isActive
                          ? "bg-indigo-600 text-white font-medium"
                          : "bg-slate-200/80 dark:bg-slate-800/80 text-slate-600 dark:text-slate-400 hover:bg-slate-300 dark:hover:bg-slate-700"
                      }`}
                    >
                      <Tag className="w-2.5 h-2.5" />
                      <span>{tag}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Footer Open Folder Quick Action */}
      <div className="p-2 border-t border-slate-200/80 dark:border-slate-800/80 bg-slate-200/30 dark:bg-[#252526]">
        <button
          onClick={() => fileInputRef.current?.click()}
          className="w-full flex items-center justify-center gap-2 py-1.5 px-3 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium rounded transition-colors"
        >
          <FolderPlus className="w-3.5 h-3.5" />
          <span>Open Local Folder...</span>
        </button>
      </div>
    </aside>
  );
};
