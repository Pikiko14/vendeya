<script setup lang="ts">
import type { DeclarationStatus } from '@vendeya/shared';
import Badge from '@/components/ui/Badge.vue';
import { STATUS_VARIANT, statusHelp, statusLabel } from '../api';

/** Estado de una declaración: pendiente, presentada o pagada. */
defineProps<{ status: DeclarationStatus | null | undefined }>();
</script>

<template>
  <Badge :variant="STATUS_VARIANT[status ?? 'PENDING']" dot :title="statusHelp(status)" data-testid="tax-status">{{ statusLabel(status) }}</Badge>
</template>
