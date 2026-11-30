import type { SaveDocument } from '@/domain/save'

export interface SaveSession {
  file: File
  document: SaveDocument
}
