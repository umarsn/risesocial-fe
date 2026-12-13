<script setup lang="ts">
import { generateCertificateSchema } from '~/schemas/cohort'
import type { useCertificatePreview } from '~/composables/useCertificatePreview'
import CertificatePdfPreview from './CertificatePdfPreview.client.vue'

const open = defineModel<boolean>('open', { required: true })
const props = defineProps<{
  preview: ReturnType<typeof useCertificatePreview>
  academyName: string
  cohortName: string
  students: AdminCohortPlacement[]
}>()
const emit = defineEmits<{ generated: [] }>()
const gradeFieldUi = {
  root: 'grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-center gap-0',
  label: 'text-sm font-normal text-muted',
  container: 'w-full'
}

const studentName = computed(() => {
  const user = props.preview.placement?.user
  return user ? `${user.first_name} ${user.last_name}`.trim() : ''
})
const studentIndex = computed(() => props.students.findIndex(student => student.id === props.preview.placement?.id))

function navigateStudent(offset: number) {
  const student = props.students[studentIndex.value + offset]
  if (studentIndex.value >= 0 && student) props.preview.open(student)
}

async function generate() {
  if (await props.preview.generate()) emit('generated')
}
</script>

<template>
  <UModal
    v-model:open="open"
    fullscreen
    title="Preview Certificate"
    description="Review the student details, grades, and certificate before issuing."
    :ui="{ title: 'text-xl font-semibold', description: 'sr-only', body: 'min-h-0 overflow-hidden p-0 sm:p-0' }"
  >
    <template #body>
      <div class="grid h-full min-h-0 grid-rows-[minmax(0,1fr)_minmax(0,1fr)] lg:grid-cols-[336px_minmax(0,1fr)] lg:grid-rows-1">
        <section class="flex min-h-0 flex-col border-default lg:border-r">
          <div class="min-h-0 flex-1 space-y-5 overflow-y-auto p-6">
          <div class="space-y-3 border-b border-default pb-5">
            <h3 class="font-semibold text-highlighted">Student Details</h3>
            <dl class="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-y-2 text-sm">
              <dt class="text-muted">Name</dt><dd class="break-words">{{ studentName || '—' }}</dd>
              <dt class="text-muted">Class</dt><dd class="break-words">{{ academyName || '—' }}</dd>
              <dt class="text-muted">Cohort</dt><dd class="break-words">{{ cohortName || '—' }}</dd>
            </dl>
          </div>
          <div>
            <h3 class="font-semibold text-highlighted">Student Grades</h3>
            <p class="mt-1 text-sm text-muted">Enter scores on a scale of 0–100.</p>
          </div>

          <UForm
            :schema="generateCertificateSchema"
            :state="preview.form"
            :disabled="preview.generating || preview.isLegacy"
            :validate-on="[]"
            class="certificate-grades space-y-4"
            @submit="preview.calculate"
          >
            <UFormField label="Assignments" name="assignments" orientation="horizontal" :ui="gradeFieldUi">
              <UInput :model-value="preview.form.assignments" type="number" min="0" max="100" step="any" class="w-full" @update:model-value="preview.setGrade('assignments', $event)" @blur="preview.roundGrade('assignments')" />
            </UFormField>
            <UFormField label="Case Study" name="case_study" orientation="horizontal" :ui="gradeFieldUi">
              <UInput :model-value="preview.form.case_study" type="number" min="0" max="100" step="any" class="w-full" @update:model-value="preview.setGrade('case_study', $event)" @blur="preview.roundGrade('case_study')" />
            </UFormField>
            <UFormField label="Final Test" name="final_test" orientation="horizontal" :ui="gradeFieldUi">
              <UInput :model-value="preview.form.final_test" type="number" min="0" max="100" step="any" class="w-full" @update:model-value="preview.setGrade('final_test', $event)" @blur="preview.roundGrade('final_test')" />
            </UFormField>
            <UFormField label="Final Score" name="final_score" orientation="horizontal" :ui="gradeFieldUi">
              <UInput :model-value="preview.form.final_score" type="number" min="0" max="100" step="any" class="w-full" @update:model-value="preview.setGrade('final_score', $event)" @blur="preview.roundGrade('final_score')" />
            </UFormField>
            <div class="pb-4 pt-4">
              <UButton type="submit" label="Calculate" color="primary" block class="text-white"
                :loading="preview.calculating" :disabled="preview.previewLoading || preview.isLegacy" />
            </div>
          </UForm>

          <div class="rounded-lg bg-elevated p-4" aria-live="polite">
            <p class="text-sm font-normal text-muted">Grade</p>
            <div class="mt-1 flex items-baseline gap-3">
              <span class="text-4xl font-bold text-highlighted">{{ preview.result?.grade ?? '—' }}</span>
            </div>
            <p v-if="preview.isLegacy" class="mt-2 text-sm text-muted">Certificates from previous versions do not have a grading system.</p>
          </div>
          </div>
          <div class="shrink-0 px-6 pb-6 pt-4">
            <div class="flex gap-2">
              <UButton label="Previous" icon="i-lucide-chevron-left" color="neutral" variant="outline" class="flex-1 justify-center" :disabled="preview.generating || studentIndex <= 0" @click="navigateStudent(-1)" />
              <UButton label="Next" trailing-icon="i-lucide-chevron-right" color="neutral" variant="outline" class="flex-1 justify-center" :disabled="preview.generating || studentIndex < 0 || studentIndex >= students.length - 1" @click="navigateStudent(1)" />
            </div>
          </div>
        </section>

        <section class="flex min-h-0 flex-col bg-elevated">
          <div class="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-auto p-6">
          <div v-if="preview.calculating || preview.previewLoading" role="status" class="flex flex-col items-center gap-3 text-sm text-muted">
            <UIcon name="i-lucide-loader-circle" class="size-8 animate-spin" aria-hidden="true" />
            <span>Loading certificate preview…</span>
          </div>
          <UAlert v-if="preview.error" color="error" variant="subtle" :description="preview.error" />
          <div v-if="preview.previewUrl" v-show="!preview.calculating && !preview.previewLoading" class="w-full max-w-5xl">
            <ClientOnly>
              <CertificatePdfPreview :src="preview.previewUrl" />
              <template #fallback><p class="text-sm text-muted">Loading certificate preview…</p></template>
            </ClientOnly>
          </div>
          <p v-else-if="!preview.previewLoading && !preview.calculating && !preview.error" class="text-sm text-muted">
            Certificate preview is unavailable.
          </p>
          </div>
          <div class="flex shrink-0 justify-center gap-3 border-t border-default bg-default p-6">
            <UButton label="Download PDF" color="neutral" variant="outline" :loading="preview.downloading" :disabled="!preview.placement?.certificate?.file_path || preview.generating" @click="preview.download" />
            <UButton :label="preview.placement?.certificate ? 'Update Certificate' : 'Issue Certificate'" icon="i-ph-certificate-bold" color="primary" class="text-white" :loading="preview.generating" :disabled="!preview.canIssue || preview.calculating || preview.previewLoading" @click="generate" />
          </div>
        </section>
      </div>
    </template>

  </UModal>
</template>

<style scoped>
.certificate-grades :deep(input[type='number']) {
  appearance: textfield;
}

.certificate-grades :deep(input[type='number']::-webkit-inner-spin-button),
.certificate-grades :deep(input[type='number']::-webkit-outer-spin-button) {
  appearance: none;
  margin: 0;
}
</style>
