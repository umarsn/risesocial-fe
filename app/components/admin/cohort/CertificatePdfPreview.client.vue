<script setup lang="ts">
const props = defineProps<{ src: string }>()
const imageUrl = ref('')
const loading = ref(true)
const failed = ref(false)
let revokeImage: (() => void) | undefined
let currentRender = 0
let enginePromise: Promise<ReturnType<typeof import('@embedpdf/engine')['localEngine']>> | undefined

async function renderPdf(src: string) {
  const renderId = ++currentRender
  loading.value = true
  failed.value = false
  revokeImage?.()
  revokeImage = undefined
  imageUrl.value = ''

  try {
    const response = await fetch(src)
    if (!response.ok) throw new Error('Could not load PDF')
    const bytes = new Uint8Array(await response.arrayBuffer())
    enginePromise ??= import('@embedpdf/engine').then(({ localEngine }) => localEngine())
    const engine = await enginePromise
    const document = await engine.open({ kind: 'bytes', bytes })
    try {
      const { pages } = await document.pages.list()
      if (!pages[0]) throw new Error('PDF has no pages')
      const image = await document.page(pages[0].ref).render.image({
        viewport: { kind: 'width', width: 2000 },
        rotation: pages[0].rotation
      })
      const rendered = await image.objectUrl()
      if (renderId !== currentRender) {
        rendered.revoke()
        return
      }
      imageUrl.value = rendered.url
      revokeImage = rendered.revoke
    } finally {
      await document.close()
    }
  } catch {
    if (renderId === currentRender) failed.value = true
  } finally {
    if (renderId === currentRender) loading.value = false
  }
}

onMounted(() => watch(() => props.src, renderPdf, { immediate: true }))
onBeforeUnmount(() => {
  currentRender++
  revokeImage?.()
  void enginePromise?.then((engine) => engine.destroy()).catch(() => {})
})
</script>

<template>
  <div class="flex w-full flex-col items-center gap-3">
    <div v-if="loading" role="status" class="flex flex-col items-center gap-3 text-sm text-muted">
      <UIcon name="i-lucide-loader-circle" class="size-8 animate-spin" aria-hidden="true" />
      <span>Loading certificate preview…</span>
    </div>
    <UAlert v-else-if="failed" color="error" variant="subtle" description="Could not display the certificate preview." />
    <img v-else :src="imageUrl" alt="Certificate preview" class="w-full rounded border border-default bg-white shadow-md" />
  </div>
</template>
