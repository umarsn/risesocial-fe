import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { defineComponent, h } from 'vue'
import { flushPromises } from '@vue/test-utils'
import { useCertificatePreview } from '../../app/composables/useCertificatePreview'
import { certificateGrade } from '../../app/utils/certificateGrade'

const { api } = vi.hoisted(() => ({ api: vi.fn() }))
mockNuxtImport('useApi', () => () => ({ api }))
const pdf = () => new Blob(['pdf'], { type: 'application/pdf' })
const student = { id: 7, academy_enrollment_id: 1, cohort_id: 2, academy_id: 3, user_id: 4, status: 'active', placed_at: null, user: { id: 4, first_name: 'Ayu', last_name: 'Sari', email: 'ayu@example.com', phone: null, avatar: null }, certificate: null }
beforeEach(() => { api.mockReset(); api.mockResolvedValue(pdf()); URL.createObjectURL = vi.fn(() => 'blob:preview'); URL.revokeObjectURL = vi.fn() })
async function setup() {
  let preview!: ReturnType<typeof useCertificatePreview>
  const wrapper = await mountSuspended(defineComponent({ setup() { preview = useCertificatePreview(); return () => h('div') } }))
  preview.open(student)
  await flushPromises()
  return { preview, wrapper }
}

describe('certificate preview', () => {
  it.each([[null, null], [0, 'D'], [59.9, 'D'], [60, 'C'], [69.9, 'C'], [70, 'B'], [89.9, 'B'], [90, 'A'], [100, 'A']] as const)('maps final score %s to %s', (score, grade) => {
    expect(certificateGrade(score)).toBe(grade)
  })
  it('loads a draft with no grade on open', async () => {
    const { preview, wrapper } = await setup()
    expect(api).toHaveBeenCalledWith('/admin/cohort-placements/7/certificate/preview', expect.objectContaining({ body: { grades: {}, grade: null } }))
    expect(preview.previewUrl).toBe('blob:preview')
    wrapper.unmount()
  })
  it('uses the manual final score, rounds it and refreshes the preview without a calculate request', async () => {
    const { preview, wrapper } = await setup()
    api.mockClear()
    preview.setGrade('assignments', '10')
    preview.setGrade('final_score', '89.96')
    expect(preview.canIssue).toBe(false)
    await preview.calculate()
    expect(preview.form.final_score).toBe('90')
    expect(preview.result).toEqual({ final_score: 90, grade: 'A' })
    expect(api).toHaveBeenCalledOnce()
    expect(api).toHaveBeenCalledWith('/admin/cohort-placements/7/certificate/preview', expect.objectContaining({ body: { grades: { assignments: 10, final_score: 90 }, grade: 'A' } }))
    expect(preview.canIssue).toBe(true)
    wrapper.unmount()
  })
  it('keeps an empty final score and grade while preserving component zero', async () => {
    const { preview, wrapper } = await setup()
    preview.setGrade('assignments', '0')
    await preview.calculate()
    expect(preview.result).toEqual({ final_score: null, grade: null })
    expect(api).toHaveBeenLastCalledWith('/admin/cohort-placements/7/certificate/preview', expect.objectContaining({ body: { grades: { assignments: 0 }, grade: null } }))
    wrapper.unmount()
  })
  it('requires a fresh preview before issue and submits manual scores and grade', async () => {
    const { preview, wrapper } = await setup()
    preview.setGrade('assignments', '30')
    preview.setGrade('final_score', '85')
    expect(await preview.generate()).toBe(false)
    await preview.calculate()
    api.mockClear()
    const certificate = { id: 42, certificate_code: '042/RISE/XII/2026', file_path: 'certificates/2/final.pdf', file_url: '/final.pdf', grades_transcript: { assignments: 30, final_score: 85, grade: 'B' } }
    api.mockResolvedValueOnce({ data: certificate }).mockResolvedValueOnce(pdf())
    expect(await preview.generate()).toBe(true)
    expect(api).toHaveBeenNthCalledWith(1, '/admin/cohort-placements/7/certificate', expect.objectContaining({ body: { grades: { assignments: 30, final_score: 85 }, grade: 'B' } }))
    wrapper.unmount()
  })
  it('loads existing scores and the stored PDF without changing their scale', async () => {
    const { preview, wrapper } = await setup()
    preview.open({ ...student, certificate: { id: 42, certificate_code: '042/RISE/XII/2026', file_path: 'certificates/2/final.pdf', file_url: '/final.pdf', grades_transcript: { assignments: 8.6, case_study: 0, final_score: 4.3, grade: 'D' } } })
    await flushPromises()
    expect(preview.form).toEqual({ assignments: '8.6', case_study: '0', final_test: '', final_score: '4.3' })
    expect(preview.result).toEqual({ final_score: 4.3, grade: 'D' })
    expect(api).toHaveBeenLastCalledWith('/admin/cohort-placements/7/certificate/download', { responseType: 'blob' })
    wrapper.unmount()
  })
  it.each([null, { assignments: 8, final_score: 8.5 }])('keeps legacy certificates read-only', async (grades_transcript) => {
    const { preview, wrapper } = await setup()
    api.mockClear()
    preview.open({ ...student, certificate: { id: 42, certificate_code: '042/RISE/XII/2026', file_path: 'certificates/2/legacy.pdf', file_url: '/legacy.pdf', grades_transcript } })
    await flushPromises()
    expect(preview.isLegacy).toBe(true)
    expect(api).toHaveBeenCalledWith('/admin/cohort-placements/7/certificate/download', { responseType: 'blob' })
    await preview.calculate()
    expect(await preview.generate()).toBe(false)
    expect(api).toHaveBeenCalledOnce()
    wrapper.unmount()
  })
  it('ignores a late preview after switching students', async () => {
    const { preview, wrapper } = await setup()
    let resolve!: (_value: Blob) => void
    api.mockReturnValueOnce(new Promise((done) => { resolve = done }))
    preview.setGrade('final_score', '90')
    const pending = preview.calculate()
    preview.open({ ...student, id: 8 })
    resolve(pdf())
    await pending
    await flushPromises()
    expect(preview.placement?.id).toBe(8)
    expect(preview.result).toBeNull()
    wrapper.unmount()
  })
})

it('shows manual final score and legacy read-only controls', async () => {
  const { default: Modal } = await import('../../app/components/admin/cohort/GenerateCertificateModal.vue')
  const { preview, wrapper: host } = await setup()
  const legacy = { ...student, certificate: { id: 42, certificate_code: '042/RISE/XII/2026', file_path: 'certificates/2/legacy.pdf', file_url: '/legacy.pdf', grades_transcript: { assignments: 8, final_score: 8.5 } } }
  preview.open(legacy)
  await flushPromises()
  const wrapper = await mountSuspended(Modal, { attachTo: document.body, props: { open: true, preview, students: [legacy], academyName: 'Carbon Accounting', cohortName: 'Cohort 5' } })
  await nextTick()
  expect(document.body.textContent).toContain('Final Score')
  expect(document.body.textContent).toContain('Certificates from previous versions do not have a grading system.')
  expect([...document.body.querySelectorAll('input[type="number"]')].some(input => (input as HTMLInputElement).value === '8.5')).toBe(true)
  const buttons = [...document.body.querySelectorAll('button')]
  expect(buttons.find(button => button.textContent?.includes('Calculate'))?.disabled).toBe(true)
  expect(buttons.find(button => button.textContent?.includes('Update Certificate'))?.disabled).toBe(true)
  expect(buttons.find(button => button.textContent?.includes('Download PDF'))?.disabled).toBe(false)
  wrapper.unmount(); host.unmount()
})
