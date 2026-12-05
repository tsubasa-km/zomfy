import { t } from '@/i18n/i18n'

/** Localizes known effort IDs and keeps an agent's label for any other level. */
export function effortName(value: string, label = value): string {
  switch (value) {
    case 'minimal': return t('Minimal')
    case 'low': return t('Low')
    case 'medium': return t('Medium')
    case 'high': return t('High')
    case 'xhigh': return t('Extra high')
    case 'max': return t('Max')
    default: return label
  }
}
