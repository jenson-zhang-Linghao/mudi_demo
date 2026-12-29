import type { Row, Values } from './schema'

export interface Overview {
  metrics: { label: string; value: string; note: string; path: string }[]
  months: { label: string; sales: number; paid: number }[]
  funnel: { label: string; count: number; amount: number }[]
  recent: Row[]
  tasks: (Row & { company?: string })[]
}
export type Dashboard = { rev: number; overview: Overview }
export type RecordRow = Row & { company?: string; paid?: number; lastNote?: string }
export type ListResult = { rev: number; page: number; total: number; rows: RecordRow[]; company?: string }
export type Group = { id: number; label: string; count: number; open: number; won: number; wins: number }
export type Report = { rev: number; groups: Group[]; total: Group }
export type Related = { kind: string; count: number; latest?: string }[]
export type Attachment = { name: string; base64: string }
export type Mutation = { rev: number; id: number } & (
  | { operation: 'save'; values: Values; file?: Attachment }
  | { operation: 'convert' | 'delete' | 'toggle' }
)
export type Receipt = { id: number; rev: number } | { error: string }
export const pageSize = 8
export const attachmentLimit = 2 * 1024 * 1024
