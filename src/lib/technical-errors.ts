import { Prisma } from '@prisma/client';

export const GENERIC_TECHNICAL_MESSAGE = 'Ocurrio un error inesperado y no se pudo completar la accion';

const MAX_STACK_LINES = 8;

const CONNECTION_MESSAGE =
  'No se pudo conectar con la base de datos. Revisa tu conexion e intentalo nuevamente en unos segundos';
const TIMEOUT_MESSAGE =
  'La operacion tardo demasiado y no se guardo ningun cambio. Intentalo nuevamente';
const OUTDATED_SCHEMA_MESSAGE =
  'La base de datos no esta actualizada para esta version de la aplicacion. Avisa al administrador';

/** Mensaje claro por codigo de Prisma. Los codigos no listados caen en el mensaje generico. */
const PRISMA_MESSAGES: Record<string, string> = {
  P1001: CONNECTION_MESSAGE,
  P1002: CONNECTION_MESSAGE,
  P1008: TIMEOUT_MESSAGE,
  P1017: CONNECTION_MESSAGE,
  P2002: 'Ya existe un registro con esos mismos datos',
  P2003: 'No se puede completar porque el registro esta relacionado con otros datos',
  P2021: OUTDATED_SCHEMA_MESSAGE,
  P2022: OUTDATED_SCHEMA_MESSAGE,
  P2024: 'El sistema esta con mucha carga en este momento. Intentalo nuevamente en unos segundos',
  P2025: 'El registro ya no existe o cambio mientras lo editabas. Actualiza la pagina e intentalo de nuevo',
  P2028: TIMEOUT_MESSAGE,
  P2034: 'Otra persona modifico los mismos datos al mismo tiempo. Intentalo nuevamente',
};

export interface TechnicalErrorDiagnosis {
  /** Texto apto para el usuario: nunca incluye consultas, rutas ni datos internos. */
  userMessage: string;
  /** Detalle para el log del servidor. */
  details: { error_name: string; error_code: string | null; error_stack: string | null };
}

/** Clasifica una excepcion inesperada: que le decimos al usuario y que dejamos en el log para los desarrolladores. */
export function diagnoseTechnicalError(error: unknown): TechnicalErrorDiagnosis {
  const code = getErrorCode(error);

  return {
    userMessage: pickUserMessage(error, code),
    details: {
      error_name: error instanceof Error ? error.name : typeof error,
      error_code: code,
      error_stack: error instanceof Error ? truncateStack(error.stack) : null,
    },
  };
}

function getErrorCode(error: unknown): string | null {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    return error.code;
  }

  if (error instanceof Prisma.PrismaClientInitializationError) {
    return error.errorCode ?? 'INITIALIZATION';
  }

  return null;
}

function pickUserMessage(error: unknown, code: string | null): string {
  if (code && PRISMA_MESSAGES[code]) {
    return PRISMA_MESSAGES[code];
  }

  if (error instanceof Prisma.PrismaClientInitializationError) {
    return CONNECTION_MESSAGE;
  }

  if (error instanceof Prisma.PrismaClientValidationError) {
    return 'Alguno de los datos enviados no tiene el formato esperado. Revisa el formulario e intentalo nuevamente';
  }

  if (error instanceof Prisma.PrismaClientRustPanicError || error instanceof Prisma.PrismaClientUnknownRequestError) {
    return 'La base de datos fallo al procesar la solicitud. Intentalo nuevamente';
  }

  return GENERIC_TECHNICAL_MESSAGE;
}

function truncateStack(stack: string | undefined): string | null {
  return stack ? stack.split('\n').slice(0, MAX_STACK_LINES).join('\n') : null;
}
