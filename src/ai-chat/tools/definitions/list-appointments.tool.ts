import { Injectable } from '@nestjs/common';
import { AppointmentStatus } from '../../../../generated/prisma/enums';
import { AppointmentsService } from '../../../appointments/appointments.service';
import type { AiChatBlock } from '../../dto/ai-chat-sse-event.type';
import { resolveToolRange } from '../helpers/date-input.helper';
import {
  assertAllowedKeys,
  expectObject,
  optionalEnum,
  optionalInteger,
  optionalString,
  optionalUuid,
} from '../helpers/input.helper';
import { sanitizeName } from '../helpers/pii-mask.helper';
import { finalizeToolResult } from '../helpers/result-budget.helper';
import type {
  AiChatTool,
  ToolContext,
  ToolExecutionResult,
} from '../tool.types';

interface ListAppointmentsInput {
  from?: unknown;
  to?: unknown;
  status?: AppointmentStatus;
  employeeId?: string;
  serviceId?: string;
  q?: string;
  page?: number | undefined;
  pageSize?: number | undefined;
  order?: 'asc' | 'desc' | undefined;
}

const STATUSES = [
  AppointmentStatus.PENDING,
  AppointmentStatus.CONFIRMED,
  AppointmentStatus.COMPLETED,
  AppointmentStatus.CANCELLED,
] as const;
const MAX_RANGE_DAYS = 62;
const MAX_LIST_ROWS = 50;

@Injectable()
export class ListAppointmentsTool implements AiChatTool<ListAppointmentsInput> {
  readonly name = 'list_appointments';
  readonly label = 'Consultando turnos';
  readonly description =
    'Listado filtrado de turnos por rango, estado, empleado, servicio o texto; devuelve datos operativos acotados sin notas ni contacto.';
  readonly inputSchema = {
    type: 'object',
    additionalProperties: false,
    properties: {
      from: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
      to: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
      status: {
        type: 'string',
        enum: ['PENDING', 'CONFIRMED', 'COMPLETED', 'CANCELLED'],
      },
      employeeId: { type: 'string', format: 'uuid' },
      serviceId: { type: 'string', format: 'uuid' },
      q: { type: 'string', minLength: 1, maxLength: 100 },
      page: { type: 'integer', minimum: 1, default: 1 },
      pageSize: { type: 'integer', minimum: 1, maximum: 50, default: 20 },
      order: { type: 'string', enum: ['asc', 'desc'], default: 'asc' },
    },
  };

  constructor(private readonly appointmentsService: AppointmentsService) {}

  parseInput(raw: unknown): ListAppointmentsInput {
    const input = expectObject(raw);
    assertAllowedKeys(input, [
      'from',
      'to',
      'status',
      'employeeId',
      'serviceId',
      'q',
      'page',
      'pageSize',
      'order',
    ]);
    const status = optionalEnum(input, 'status', STATUSES);
    const employeeId = optionalUuid(input, 'employeeId');
    const serviceId = optionalUuid(input, 'serviceId');
    const q = optionalString(input, 'q', { max: 100 });
    const page = optionalInteger(input, 'page', { min: 1, defaultValue: 1 });
    const pageSize = optionalInteger(input, 'pageSize', {
      min: 1,
      max: MAX_LIST_ROWS,
      defaultValue: 20,
    });
    const order = optionalEnum(input, 'order', ['asc', 'desc'] as const, 'asc');
    return {
      from: input.from,
      to: input.to,
      ...(status !== undefined ? { status } : {}),
      ...(employeeId !== undefined ? { employeeId } : {}),
      ...(serviceId !== undefined ? { serviceId } : {}),
      ...(q !== undefined ? { q } : {}),
      page,
      pageSize,
      order,
    };
  }

  async execute(
    input: ListAppointmentsInput,
    ctx: ToolContext,
  ): Promise<ToolExecutionResult> {
    const range = resolveToolRange(input, {
      timezone: ctx.timezone,
      now: ctx.now,
      maxDays: MAX_RANGE_DAYS,
      defaultDays: 7,
    });
    const page = input.page ?? 1;
    const pageSize = input.pageSize ?? 20;

    const result = await this.appointmentsService.findPaged(
      {
        from: range.from,
        to: range.to,
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.employeeId !== undefined
          ? { employeeId: input.employeeId }
          : {}),
        ...(input.serviceId !== undefined
          ? { serviceId: input.serviceId }
          : {}),
        ...(input.q !== undefined ? { q: input.q } : {}),
        page,
        pageSize,
        order: input.order ?? 'asc',
      },
      ctx.user,
    );

    const items = result.items.map((appointment) => ({
      id: appointment.id,
      startsAt: appointment.startsAt.toISOString(),
      endsAt: appointment.endsAt.toISOString(),
      status: appointment.status,
      service: appointment.service
        ? {
            id: appointment.service.id,
            name: sanitizeName(appointment.service.name),
          }
        : null,
      employee: {
        id: appointment.employee.id,
        name: sanitizeName(appointment.employee.name),
      },
      customer: {
        id: appointment.customer.id,
        name: sanitizeName(appointment.customer.name),
      },
      hasNotes: Boolean(appointment.notes && appointment.notes.length > 0),
      extended: appointment.extendedSlots > 0,
    }));

    const truncated = page * pageSize < result.total;
    const data = {
      meta: {
        from: range.from,
        to: range.to,
        timezone: ctx.timezone,
      },
      items,
      page: result.page,
      pageSize: result.pageSize,
      total: result.total,
      truncated,
    };

    const block: AiChatBlock = {
      type: 'table',
      title: 'Turnos',
      columns: [
        { key: 'startsAt', label: 'Inicio', format: 'datetime' },
        { key: 'status', label: 'Estado', format: 'text' },
        { key: 'service', label: 'Servicio', format: 'text' },
        { key: 'employee', label: 'Empleado', format: 'text' },
        { key: 'customer', label: 'Cliente', format: 'text' },
      ],
      rows: items.map((item) => ({
        startsAt: item.startsAt,
        status: item.status,
        service: item.service?.name ?? null,
        employee: item.employee.name,
        customer: item.customer.name,
      })),
      ...(truncated ? { truncated: true } : {}),
      meta: {
        from: range.from,
        to: range.to,
        timezone: ctx.timezone,
      },
    };

    return finalizeToolResult({
      data,
      blocks: [block],
      summary: `Turnos del ${range.from} al ${range.to}: ${items.length} de ${result.total}`,
      rowCount: items.length,
      truncated,
    });
  }
}
