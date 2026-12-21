import { Plus, Trash2 } from 'lucide-react'

import { Select } from '@/components/Select'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { Service } from '@/features/prices/api'
import { formatRupees } from '@/lib/format'

import { AREA_MESSAGES, areaProblem, MAX_LINES, type QuoteLineInput } from './quoteInput'

type Props = {
  lines: QuoteLineInput[]
  services: Service[]
  onChange: (key: number, patch: Partial<QuoteLineInput>) => void
  onAdd: () => void
  onRemove: (key: number) => void
}

/** One or more "service + square feet" blocks. Used by the quote calculator and when making a job. */
export function LineEditor({ lines, services, onChange, onAdd, onRemove }: Props) {
  return (
    <div className="flex flex-col gap-4">
      {lines.map((line, index) => {
        const problem = areaProblem(line.area)
        return (
          <div key={line.key} role="group" aria-label={`Service ${index + 1}`} className="flex flex-col gap-3 rounded-xl border p-4">
            <div className="flex flex-col gap-2">
              <Label htmlFor={`service-${line.key}`}>Service {lines.length > 1 ? index + 1 : ''}</Label>
              <Select id={`service-${line.key}`} value={line.serviceId} onChange={(event) => onChange(line.key, { serviceId: event.target.value })}>
                <option value="">Choose a service…</option>
                {services.map((service) => (
                  <option key={service.id} value={String(service.id)}>
                    {service.name} ({formatRupees(service.rate_per_sqft)}/sq ft)
                  </option>
                ))}
              </Select>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor={`area-${line.key}`}>Area (square feet)</Label>
              <Input
                id={`area-${line.key}`}
                inputMode="decimal"
                autoComplete="off"
                value={line.area}
                aria-invalid={problem ? true : undefined}
                aria-describedby={problem ? `area-error-${line.key}` : undefined}
                onChange={(event) => onChange(line.key, { area: event.target.value })}
              />
              {problem ? (
                <p id={`area-error-${line.key}`} className="text-base text-destructive">
                  {AREA_MESSAGES[problem]}
                </p>
              ) : null}
            </div>
            {lines.length > 1 ? (
              <Button type="button" variant="ghost" className="self-start" onClick={() => onRemove(line.key)}>
                <Trash2 aria-hidden />
                Remove service {index + 1}
              </Button>
            ) : null}
          </div>
        )
      })}
      <Button type="button" variant="outline" size="lg" disabled={lines.length >= MAX_LINES} onClick={onAdd}>
        <Plus aria-hidden />
        Add another service
      </Button>
    </div>
  )
}
