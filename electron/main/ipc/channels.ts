/**
 * Centralized Electron IPC channel registry.
 * Shared across main process handlers and preload contextBridge bindings.
 */
export const IPC_CHANNELS = {
  WINDOW_MINIMIZE: 'window:minimize',
  WINDOW_MAXIMIZE: 'window:maximize',
  WINDOW_CLOSE: 'window:close',
  WINDOW_IS_MAXIMIZED: 'window:is-maximized',
  WINDOW_STATE_CHANGED: 'window:state-changed',

  LIBRARY_OPEN_DIALOG: 'library:open-directory-dialog',
  LIBRARY_GET_FOLDERS: 'library:get-folders',
  LIBRARY_SAVE_FOLDERS: 'library:save-folders',
  LIBRARY_DELETE_FOLDER: 'library:delete-folder',
  LIBRARY_GET_IMAGES: 'library:get-images',
  LIBRARY_QUERY_IMAGES: 'library:query-images',
  LIBRARY_RECONCILE: 'library:reconcile',
  LIBRARY_UPLOAD_IMAGES: 'library:upload-images',
  LIBRARY_SYNC_EVENT: 'library:sync-event',

  THUMBNAIL_REQUEST_BATCH: 'thumbnail:request-batch',
  THUMBNAIL_CANCEL: 'thumbnail:cancel',
  THUMBNAIL_INVALIDATE: 'thumbnail:invalidate',

  GALLERIES_GET_ALL: 'galleries:get-all',
  GALLERIES_SAVE_ALL: 'galleries:save-all',
  GALLERIES_DELETE: 'galleries:delete',
  GALLERIES_GET_RELATIONS: 'galleries:get-relations',
  GALLERIES_ADD_RELATION: 'galleries:add-relation',
  GALLERIES_REMOVE_RELATION: 'galleries:remove-relation',

  TAGS_GET_ALL: 'tags:get-all',
  TAGS_GET_BY_IMAGE: 'tags:get-by-image',
  TAGS_ADD: 'tags:add',
  TAGS_REMOVE: 'tags:remove',

  FAVORITES_GET_ALL: 'favorites:get-all',
  FAVORITES_SET: 'favorites:set',

  WORKER_PROCESS_IMAGE: 'worker:process-image',

  FILEOPS_PICK_DESTINATION: 'fileops:pick-destination',
  FILEOPS_DELETE_IMAGES: 'fileops:delete-images',
  FILEOPS_COPY_IMAGES: 'fileops:copy-images',
  FILEOPS_CANCEL_OPERATION: 'fileops:cancel-operation',
  FILEOPS_DETECT_FORMAT: 'fileops:detect-format',
  FILEOPS_SUPPORTED_FORMATS: 'fileops:supported-formats',
  FILEOPS_SAVE_IMAGE_AS: 'fileops:save-image-as',
} as const;
