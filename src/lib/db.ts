export { db, sqlite } from "@/lib/database/connection";
export {
  getSubdirectoriesForRoot,
  getUniqueDirectories,
} from "@/lib/database/browse-repository";
export {
  attachFileToCollection,
  collectionExists,
  collectionNameExists,
  convertToRegularCollection,
  createCollection,
  createSmartCollection,
  deleteCollection,
  detachFileFromCollection,
  getAllCollections,
  getCollectionById,
  getCollectionsForFiles,
  getSmartCollectionCount,
  getSmartCollectionCounts,
  renameCollection,
  updateCollectionColor,
  updateCollectionFilter,
} from "@/lib/database/collection-repository";
export {
  batchMarkRemoved,
  batchTouchFiles,
  batchTouchActiveFiles,
  batchUpdateFileMetadata,
  batchUpsertFiles,
  getAllFilesIncludingRemoved,
  getScanCleanupRows,
  getFileById,
  getFileByPath,
  getFileIdsScannedSince,
  getFilesByIds,
  getFilesByIdsRaw,
  getFilesByPaths,
  getScanExistingRows,
  getFileCount,
  getFiles,
  markFileRemoved,
  reconcileMovedFiles,
  analyzeStatistics,
  setFavorites,
  setFileTagBatch,
  toggleFavorite,
  touchFileAsSeen,
  upsertFile,
} from "@/lib/database/file-repository";
export {
  getExtensionEnabled,
  getLibraryRoot,
  getLibraryRoots,
  getLibraryStats,
  getMetadataExtractionVersion,
  getOnboardingVersion,
  addLibraryRoot,
  removeLibraryRoot,
  setExtensionEnabled,
  setLibraryRoot,
  setLibraryRoots,
  setMetadataExtractionVersion,
  setOnboardingVersion,
} from "@/lib/database/settings-repository";
export {
  attachTagToFile,
  attachTagToFileWithOrigin,
  attachTagsBatch,
  coverageAggregate,
  coverageMemberPage,
  createTag,
  deleteTag,
  detachAttachmentsByOrigin,
  detachTagFromFile,
  getAllTags,
  getTagAliases,
  getTagFileCounts,
  getAttachmentsForFiles,
  getAttachmentsWithTagsForFiles,
  getTagsForFile,
  getTagsForFiles,
  mergeTags,
  renameTagPreservingAlias,
  resolveTagAlias,
  renameTag,
  updateTagColor,
} from "@/lib/database/tag-repository";

export {
  deleteEmbeddingsForFile,
  getFileEmbedding,
  listEmbeddingIds,
  listEmbeddings,
  upsertFileEmbedding,
} from "@/lib/database/embedding-repository";

export {
  deleteFileAnalysisRecord,
  getFileAnalysisRecord,
  upsertFileAnalysisRecord,
} from "@/lib/database/analysis-repository";

export {
  createFileRegion,
  deleteFileRegion,
  getFileRegion,
  listFileRegions,
  updateFileRegion,
} from "@/lib/database/region-repository";

import { sqlite } from "@/lib/database/connection";
import { SqliteAudioFileRepository } from "@/lib/database/file-repository";
import { SqliteTagRepository } from "@/lib/database/tag-repository";
import { SqliteCollectionRepository } from "@/lib/database/collection-repository";
import { SqliteSettingsRepository } from "@/lib/database/settings-repository";
import { SqliteBrowseRepository } from "@/lib/database/browse-repository";

import type { CollectionService, FavoriteService, LibraryService, TagService } from "@yard-core";

export type AppServices = {
  fileRepository: SqliteAudioFileRepository;
  tagRepository: SqliteTagRepository;
  collectionRepository: SqliteCollectionRepository;
  settingsRepository: SqliteSettingsRepository;
  browseRepository: SqliteBrowseRepository;
  libraryService: LibraryService;
  tagService: TagService;
  collectionService: CollectionService;
  favoriteService: FavoriteService;
};

let _services: AppServices | null = null;

export function getAppServices(): AppServices {
  if (!_services) {
    const fileRepo = new SqliteAudioFileRepository(sqlite);
    const tagRepo = new SqliteTagRepository(sqlite);
    const collectionRepo = new SqliteCollectionRepository(sqlite);
    const settingsRepo = new SqliteSettingsRepository(sqlite);
    const browseRepo = new SqliteBrowseRepository(sqlite);

    _services = {
      fileRepository: fileRepo,
      tagRepository: tagRepo,
      collectionRepository: collectionRepo,
      settingsRepository: settingsRepo,
      browseRepository: browseRepo,
      libraryService: {
        getLibraryRoot: () => settingsRepo.getLibraryRoot(),
        setLibraryRoot: (root: string) => settingsRepo.setLibraryRoot(root),
        getLibraryStats: () => settingsRepo.getLibraryStats(),
      },
      tagService: tagRepo,
      collectionService: collectionRepo,
      favoriteService: fileRepo,
    };
  }
  return _services;
}

/** Guarded services exposed to extension operations (v2 host bindings). */
export type AppExtensionServices = {
  library: LibraryService;
  files: { markRemoved: (fileIds: string[]) => void };
  collections: CollectionService;
  tags: TagService;
  favorites: FavoriteService;
};

export function createExtensionServices(): AppExtensionServices {
  const services = getAppServices();
  return {
    library: services.libraryService,
    files: {
      markRemoved: (fileIds: string[]) => {
        const removedAt = new Date().toISOString();
        const paths = services.fileRepository.getFilesByIds(fileIds).map((file) => file.path);
        if (paths.length > 0) {
          services.fileRepository.batchMarkRemoved(paths, removedAt, removedAt);
        }
      },
    },
    collections: services.collectionService,
    tags: services.tagService,
    favorites: services.favoriteService,
  };
}
