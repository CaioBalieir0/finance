import { Alert, IconButton, Tooltip } from '@mui/material'
import { FileSpreadsheet, FileText, Sheet } from 'lucide-react'
import { useState } from 'react'
import { createExportFile, type ExportFormat, type ExportTable } from '../table-export'

export function TableExportActions({ table }: { table: ExportTable }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const download = async (format: ExportFormat) => {
    setBusy(true)
    setError(false)
    try {
      const file = await createExportFile(table, format)
      const url = URL.createObjectURL(file.blob)
      const link = document.createElement('a')
      link.href = url
      link.download = file.name
      document.body.appendChild(link)
      link.click()
      link.remove()
      // Give the browser time to start the download before releasing its URL.
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }
  return <div className="mb-3 flex flex-wrap items-center justify-end gap-1" role="group" aria-label={`Exportar ${table.title}`} aria-busy={busy}>
    {([{ format: 'xlsx', label: 'Excel', Icon: FileSpreadsheet }, { format: 'pdf', label: 'PDF', Icon: FileText }, { format: 'csv', label: 'CSV', Icon: Sheet }] as const).map(({ format, label, Icon }) => <Tooltip key={format} title={`Baixar ${label}`}><span><IconButton aria-label={`Baixar ${label}`} disabled={busy || table.rows.length === 0} onClick={() => void download(format)} sx={{ color: '#173d36', minWidth: 44, minHeight: 44 }}><Icon size={20} /></IconButton></span></Tooltip>)}
    {error && <Alert severity="error" className="w-full">Não foi possível gerar o arquivo. Tente novamente.</Alert>}
  </div>
}
