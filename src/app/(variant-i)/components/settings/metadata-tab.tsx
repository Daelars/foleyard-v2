"use client";

import { useRef, useState } from "react";
import { Filter, ListMusic, Pencil, Plus, Tag as TagIcon } from "lucide-react";

import type { MetadataTabProps } from "@/components/settings/types";

import { Block, Chip, RemoveAction, SettingsButton, SettingsInput, TabHead } from "./parts";

export function V3SettingsMetadataTab({ collections, tags, onCreateCollection, onDeleteCollection, onRenameCollection, onConvertToRegularCollection, onCreateTag, onDeleteTag }: MetadataTabProps) {
  const [newCollectionName, setNewCollectionName] = useState("");
  const [newTagName, setNewTagName] = useState("");
  const [confirmingDelete, setConfirmingDelete] = useState<
    { kind: "collection" | "tag"; id: string } | null
  >(null);
  const collectionInputRef = useRef<HTMLInputElement>(null);
  const tagInputRef = useRef<HTMLInputElement>(null);
  const handleCreateCollection = async () => {
    const name = newCollectionName.trim();
    if (!name) return;

    await onCreateCollection(name);
    setNewCollectionName("");
  };

  const handleDeleteCollection = async (id: string) => {
    await onDeleteCollection(id);
    collectionInputRef.current?.focus();
  };

  const handleCreateTag = async () => {
    const name = newTagName.trim();
    if (!name) return;

    await onCreateTag(name);
    setNewTagName("");
  };

  const handleDeleteTag = async (id: string) => {
    await onDeleteTag(id);
    tagInputRef.current?.focus();
  };

  const isConfirming = (kind: "collection" | "tag", id: string) =>
    confirmingDelete?.kind === kind && confirmingDelete.id === id;

  return (
    <div className="v8s-tab">
      <TabHead title="Collections & tags">
        Manage library organization without leaving the settings panel.
      </TabHead>

      <Block icon={ListMusic} title="Collections" meta={<Chip>{collections.length}</Chip>}>
        <div className="v8s-create">
          <SettingsInput
            ref={collectionInputRef}
            placeholder="Collection name"
            value={newCollectionName}
            onChange={(event) => setNewCollectionName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") void handleCreateCollection();
            }}
            aria-label="Collection name"
          />
          <SettingsButton
            tone="primary"
            onClick={handleCreateCollection}
            disabled={!newCollectionName.trim()}
          >
            <Plus aria-hidden />
            Create
          </SettingsButton>
        </div>

        <div className="v8s-rows">
          {collections.length === 0 ? (
            <p className="v8s-empty">No collections yet.</p>
          ) : (
            collections.map((collection) => {
              const isSmart = Boolean(collection.isSmart);
              const Icon = isSmart ? Filter : ListMusic;
              const confirming = isConfirming("collection", collection.id);
              return (
                <div key={collection.id} className="v8s-item">
                  <Icon aria-hidden className="v8s-item-icon" />
                  <span className="v8s-item-name">
                    <span>{collection.name}</span>
                    {isSmart && <span className="v8s-pill">Smart</span>}
                  </span>
                  <span className="v8s-item-count">{collection.fileCount ?? 0}</span>
                  {confirming ? null : (
                    <span className="v8s-item-acts">
                      {isSmart && onConvertToRegularCollection && (
                        <button
                          type="button"
                          className="v8s-act"
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => onConvertToRegularCollection(collection.id)}
                          aria-label={`Convert ${collection.name} to a regular collection`}
                          title="Convert to regular collection"
                        >
                          <ListMusic aria-hidden />
                        </button>
                      )}
                      {onRenameCollection && (
                        <button
                          type="button"
                          className="v8s-act"
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => onRenameCollection(collection.id, collection.name)}
                          aria-label={`Rename ${collection.name}`}
                        >
                          <Pencil aria-hidden />
                        </button>
                      )}
                    </span>
                  )}
                  <span className={confirming ? undefined : "v8s-item-acts"}>
                    <RemoveAction
                      label={`Delete collection ${collection.name}`}
                      verb="Delete"
                      asking={confirming}
                      onAsk={() => setConfirmingDelete({ kind: "collection", id: collection.id })}
                      onCancel={() => setConfirmingDelete(null)}
                      onConfirm={() => {
                        setConfirmingDelete(null);
                        void handleDeleteCollection(collection.id);
                      }}
                    />
                  </span>
                </div>
              );
            })
          )}
        </div>
      </Block>

      <Block icon={TagIcon} title="Tags" meta={<Chip>{tags.length}</Chip>}>
        <div className="v8s-create">
          <SettingsInput
            ref={tagInputRef}
            placeholder="New tag name"
            value={newTagName}
            onChange={(event) => setNewTagName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") void handleCreateTag();
            }}
            aria-label="New tag name"
          />
          <SettingsButton tone="primary" onClick={handleCreateTag} disabled={!newTagName.trim()}>
            <Plus aria-hidden />
            Add
          </SettingsButton>
        </div>

        <div className="v8s-rows">
          {tags.length === 0 ? (
            <p className="v8s-empty">No tags yet.</p>
          ) : (
            tags.map((tag) => {
              const confirming = isConfirming("tag", tag.id);
              return (
                <div key={tag.id} className="v8s-item">
                  <span aria-hidden className="v8s-dot" style={{ backgroundColor: tag.color }} />
                  <span className="v8s-item-name">
                    <span>{tag.name}</span>
                  </span>
                  <span className={confirming ? undefined : "v8s-item-acts"}>
                    <RemoveAction
                      label={`Delete tag ${tag.name}`}
                      verb="Delete"
                      asking={confirming}
                      onAsk={() => setConfirmingDelete({ kind: "tag", id: tag.id })}
                      onCancel={() => setConfirmingDelete(null)}
                      onConfirm={() => {
                        setConfirmingDelete(null);
                        void handleDeleteTag(tag.id);
                      }}
                    />
                  </span>
                </div>
              );
            })
          )}
        </div>
      </Block>
    </div>
  );
}
