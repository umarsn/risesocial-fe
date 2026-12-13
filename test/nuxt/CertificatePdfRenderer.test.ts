import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import CertificatePdfPreview from '../../app/components/admin/cohort/CertificatePdfPreview.client.vue'

const mocks = vi.hoisted(() => ({ open: vi.fn(), close: vi.fn(), destroy: vi.fn(), revoke: vi.fn(), image: vi.fn() }))
vi.mock('@embedpdf/engine', () => ({ localEngine: () => ({ open: mocks.open, destroy: mocks.destroy }) }))

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, arrayBuffer: async () => new Uint8Array([1, 2]).buffer }))
  mocks.destroy.mockResolvedValue(undefined)
  mocks.close.mockResolvedValue(undefined)
  mocks.image.mockResolvedValue({ objectUrl: async () => ({ url: 'blob:rendered', revoke: mocks.revoke }) })
  mocks.open.mockResolvedValue({
    pages: { list: async () => ({ pages: [{ ref: 'page1', rotation: 0 }] }) },
    page: () => ({ render: { image: mocks.image } }),
    close: mocks.close
  })
})

afterEach(() => vi.unstubAllGlobals())

describe('certificate PDF renderer', () => {
  it('renders the first PDF page without a browser PDF iframe and releases resources', async () => {
    const wrapper = await mountSuspended(CertificatePdfPreview, { props: { src: 'blob:pdf' } })
    await flushPromises()
    expect(wrapper.find('img').attributes('src')).toBe('blob:rendered')
    expect(wrapper.find('iframe').exists()).toBe(false)
    expect(mocks.image).toHaveBeenCalledWith(expect.objectContaining({ viewport: { kind: 'width', width: 2000 } }))
    expect(mocks.close).toHaveBeenCalledOnce()
    wrapper.unmount()
    await flushPromises()
    expect(mocks.revoke).toHaveBeenCalledOnce()
    expect(mocks.destroy).toHaveBeenCalledOnce()
  })

  it('shows an accessible failure when rendering fails', async () => {
    mocks.open.mockRejectedValueOnce(new Error('invalid PDF'))
    const wrapper = await mountSuspended(CertificatePdfPreview, { props: { src: 'blob:pdf' } })
    await flushPromises()
    expect(wrapper.text()).toContain('Could not display the certificate preview.')
    wrapper.unmount()
  })
})
