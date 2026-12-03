'use server';

import { createHash } from 'node:crypto';

import { executeAction } from '@/lib/action-runner';
import { buildDeliveryLabelPdf } from '@/lib/delivery-label-pdf';
import { ValidationError } from '@/lib/errors';
import { openDeliveriesFor } from '@/lib/order-access';
import { prisma } from '@/lib/prisma';
import { requireRole, requireSession } from '@/lib/session';
import { requireText } from '@/lib/validation';

const TEMPLATE_KEY = 'DELIVERY_LABEL_TEMPLATE';
// Solo se acepta la primera pagina ya limpia, nunca un PDF arbitrario ni el documento con las seis etiquetas.
const TEMPLATE_HASH = '856efe0a82a9acd7a26c17f7fab9e201b6485a0ccbb950216a7259f367f470f9';

export async function installDeliveryLabelTemplate(form: FormData) {
  return executeAction('deliveryLabels.install', async () => {
    const session = await requireRole('ADMIN');
    const file = form.get('template');
    if (!(file instanceof Blob) || file.size > 700_000) throw new ValidationError('Plantilla de etiqueta no valida');
    const bytes = Buffer.from(await file.arrayBuffer());
    if (createHash('sha256').update(bytes).digest('hex') !== TEMPLATE_HASH) {
      throw new ValidationError('La plantilla no coincide con la primera pagina del PDF de ejemplo');
    }

    const data = { value: bytes.toString('base64'), updatedById: session.userId };
    await prisma.setting.upsert({ where: { key: TEMPLATE_KEY }, create: { key: TEMPLATE_KEY, ...data }, update: data });
    return null;
  });
}

export async function downloadDeliveryLabel(orderId: string, address: string) {
  return executeAction('deliveryLabels.download', async (trace) => {
    const session = await requireSession();
    const order = await prisma.order.findFirst({
      where: { ...openDeliveriesFor(session), id: requireText(orderId, 'envio') },
      select: { id: true },
    });
    if (!order) throw new ValidationError('El envio ya no esta activo o no tienes acceso a el');
    trace.setBusinessId(order.id);

    const template = await prisma.setting.findUnique({ where: { key: TEMPLATE_KEY }, select: { value: true } });
    if (!template) throw new ValidationError('Falta la plantilla de etiquetas. Un administrador debe cargarla en Parametros');
    const pdf = await buildDeliveryLabelPdf(Buffer.from(template.value, 'base64'), address);
    return { pdf, filename: `etiqueta-${order.id}.pdf` };
  });
}
