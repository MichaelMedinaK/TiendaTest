import { ActionTrace } from './action-logger';
import { ActionResult, failure, success } from './action-result';
import { BusinessError } from './errors';
import { diagnoseTechnicalError } from './technical-errors';

type ActionHandler<TData> = (trace: ActionTrace) => Promise<TData>;

/**
 * Punto unico de ejecucion de Server Actions: traza agregada, mapeo de
 * excepciones de negocio y contrato de salida homogeneo.
 */
export async function executeAction<TData>(
  actionName: string,
  handler: ActionHandler<TData>,
): Promise<ActionResult<TData>> {
  const trace = new ActionTrace(actionName);

  try {
    const data = await handler(trace);
    trace.flush('OK');
    return success(data);
  } catch (error) {
    if (error instanceof BusinessError) {
      trace.flush('BUSINESS_ERROR', error.message);
      return failure<TData>(error.message);
    }

    const { userMessage, details } = diagnoseTechnicalError(error);
    trace.flush('TECHNICAL_ERROR', error instanceof Error ? error.message : String(error), details);
    // El codigo permite al usuario reportar el fallo y a los desarrolladores buscarlo en el log (campo error_ref).
    return failure<TData>(`${userMessage}. Si el problema continua, avisa a soporte con el codigo ${trace.reference}`);
  }
}
