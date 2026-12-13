import { certificateGrade } from '~/utils/certificateGrade'

interface CertificateResult {
  final_score: number | null
  grade: 'A' | 'B' | 'C' | 'D' | null
}

export function useCertificatePreview() {
  const { api } = useApi()
  const placement = ref<AdminCohortPlacement | null>(null)
  const isLegacy = computed(() => {
    const certificate = placement.value?.certificate
    return !!certificate && !Object.prototype.hasOwnProperty.call(certificate.grades_transcript ?? {}, 'grade')
  })
  const form = reactive({ assignments: '', case_study: '', final_test: '', final_score: '' })
  const result = ref<CertificateResult | null>(null)
  const previewUrl = ref<string | null>(null)
  const previewStale = ref(false)
  const calculating = ref(false)
  const previewLoading = ref(false)
  const generating = ref(false)
  const downloading = ref(false)
  const error = ref('')
  const canIssue = computed(() => {
    const score = form.final_score === '' ? null : Number(form.final_score)
    return !!previewUrl.value && !isLegacy.value && !previewStale.value && (score === null || Number.isFinite(score) && score >= 0 && score <= 100) && (result.value?.grade ?? null) === certificateGrade(score)
  })
  let requestId = 0
  let initialPreviewLoading = false

  function invalidate(clearPreview = true) {
    requestId++
    initialPreviewLoading = false
    result.value = null
    error.value = ''
    calculating.value = false
    previewLoading.value = false
    previewStale.value = !clearPreview && !!previewUrl.value
    if (clearPreview && previewUrl.value) URL.revokeObjectURL(previewUrl.value)
    if (clearPreview) previewUrl.value = null
  }

  watch(form, () => {
    if (initialPreviewLoading && !previewUrl.value) {
      result.value = null
      previewStale.value = true
      return
    }
    invalidate(false)
  }, { flush: 'sync' })
  onScopeDispose(() => invalidate())

  function setGrade(field: keyof typeof form, value: string | number | null | undefined) {
    form[field] = value === null || value === undefined ? '' : String(value)
  }

  function roundGrade(field: keyof typeof form) {
    const value = form[field]
    const number = Number(value)
    if (value !== '' && Number.isFinite(number) && number >= 0 && number <= 100) {
      form[field] = String(Math.round((number + Number.EPSILON) * 10) / 10)
    }
  }

  function roundForm() {
    (Object.keys(form) as (keyof typeof form)[]).forEach(roundGrade)
  }

  async function fetchPreview(placementId: number, grades: Record<string, number>, grade: CertificateResult['grade']) {
    const pdf = await api<Blob>(`/admin/cohort-placements/${placementId}/certificate/preview`, {
      method: 'POST', body: { grades, grade }, responseType: 'blob'
    })
    if (!(pdf instanceof Blob) || pdf.type !== 'application/pdf') throw new Error('Invalid PDF response')
    return pdf
  }

  function setPreview(pdf: Blob, formSnapshot: string) {
    const url = URL.createObjectURL(pdf)
    if (previewUrl.value) URL.revokeObjectURL(previewUrl.value)
    previewUrl.value = url
    previewStale.value = JSON.stringify(form) !== formSnapshot
  }

  function open(student: AdminCohortPlacement) {
    invalidate()
    const saved = student.certificate?.grades_transcript
    Object.assign(form, { assignments: saved?.assignments?.toString() ?? '', case_study: saved?.case_study?.toString() ?? '', final_test: saved?.final_test?.toString() ?? '', final_score: saved?.final_score?.toString() ?? '' })
    placement.value = student
    if (saved) result.value = { final_score: saved.final_score ?? null, grade: isLegacy.value ? null : saved.grade ?? null }
    const id = requestId
    initialPreviewLoading = true
    previewLoading.value = true
    const formSnapshot = JSON.stringify(form)
    const request = student.certificate
      ? api<Blob>(`/admin/cohort-placements/${student.id}/certificate/download`, { responseType: 'blob' })
      : fetchPreview(student.id, {}, null)
    request.then((pdf) => {
      if (!(pdf instanceof Blob) || pdf.type !== 'application/pdf') throw new Error('Invalid PDF response')
      if (id === requestId) setPreview(pdf, formSnapshot)
    }).catch(() => {
      if (id === requestId) error.value = 'Certificate preview is unavailable. Please try again.'
    }).finally(() => {
      if (id === requestId) {
        initialPreviewLoading = false
        previewLoading.value = false
      }
    })
  }

  function close() {
    invalidate()
    placement.value = null
  }

  async function calculate() {
    if (!placement.value || isLegacy.value || calculating.value || previewLoading.value) return
    roundForm()
    invalidate(false)
    const id = requestId
    const placementId = placement.value.id
    const grades = Object.fromEntries(
      Object.entries(form).filter(([, value]) => value !== '').map(([key, value]) => [key, Number(value)])
    )
    const grade = certificateGrade(grades.final_score ?? null)
    result.value = { final_score: grades.final_score ?? null, grade }
    previewStale.value = true
    previewLoading.value = true
    try {
      const formSnapshot = JSON.stringify(form)
      const pdf = await fetchPreview(placementId, grades, grade)
      if (id !== requestId) return
      setPreview(pdf, formSnapshot)
    } catch {
      if (id === requestId) error.value = 'Certificate calculation or preview is unavailable. Please try again.'
    } finally {
      if (id === requestId) {
        calculating.value = false
        previewLoading.value = false
      }
    }
  }

  async function generate() {
    if (!placement.value || !canIssue.value || generating.value || calculating.value || previewLoading.value) return false
    const rawGrades = Object.values(form).filter(value => value !== '').map(Number)
    if (rawGrades.some(value => !Number.isFinite(value) || value < 0 || value > 100)) {
      error.value = 'Scores must be between 0 and 100.'
      return false
    }
    roundForm()
    const id = requestId
    const placementId = placement.value.id
    const grades = Object.fromEntries(Object.entries(form).filter(([, value]) => value !== '').map(([key, value]) => [key, Number(value)]))
    generating.value = true
    error.value = ''
    try {
      const response = await api<ApiResponse<NonNullable<AdminCohortPlacement['certificate']>>>(`/admin/cohort-placements/${placementId}/certificate`, { method: 'POST', body: { grades, grade: certificateGrade(grades.final_score ?? null) } })
      if (id === requestId && placement.value?.id === placementId) {
        placement.value = { ...placement.value, certificate: response.data }
        const saved = response.data.grades_transcript
        if (saved) result.value = { final_score: saved.final_score ?? null, grade: saved.grade ?? null }
        try {
          const pdf = await api<Blob>(`/admin/cohort-placements/${placementId}/certificate/download`, { responseType: 'blob' })
          if (id === requestId && pdf instanceof Blob && pdf.type === 'application/pdf') setPreview(pdf, JSON.stringify(form))
        } catch {
          if (id === requestId) error.value = 'Certificate generated, but its preview could not be loaded.'
        }
      }
      return true
    } catch {
      if (id === requestId) error.value = 'Certificate could not be generated. Please try again.'
      return false
    } finally {
      generating.value = false
    }
  }

  async function download() {
    if (!placement.value?.certificate?.file_path || downloading.value) return
    downloading.value = true
    try {
      const pdf = await api<Blob>(`/admin/cohort-placements/${placement.value.id}/certificate/download`, { responseType: 'blob' })
      if (!(pdf instanceof Blob) || pdf.type !== 'application/pdf') throw new Error('Invalid PDF response')
      const url = URL.createObjectURL(pdf)
      const link = document.createElement('a')
      link.href = url
      link.download = `certificate-${placement.value.id}.pdf`
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch {
      error.value = 'Certificate could not be downloaded. Please try again.'
    } finally {
      downloading.value = false
    }
  }

  return reactive({ placement, isLegacy, canIssue, form, result, previewUrl, previewStale, calculating, previewLoading, generating, downloading, error, setGrade, roundGrade, open, close, calculate, generate, download })
}
