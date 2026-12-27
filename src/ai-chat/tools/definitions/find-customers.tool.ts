import { Injectable } from '@nestjs/common';
import { CustomersService } from '../../../customers/customers.service';
import type { AiChatBlock } from '../../dto/ai-chat-sse-event.type';
import {
  assertAllowedKeys,
  expectObject,
  optionalInteger,
  optionalString,
} from '../helpers/input.helper';
import { maskEmail, maskPhone, sanitizeName } from '../helpers/pii-mask.helper';
import { finalizeToolResult } from '../helpers/result-budget.helper';
import { ToolInputError } from '../tool.errors';
import type {
  AiChatTool,
  ToolContext,
  ToolExecutionResult,
} from '../tool.types';

interface FindCustomersInput {
  query: string;
  limit?: number | undefined;
}

@Injectable()
export class FindCustomersTool implements AiChatTool<FindCustomersInput> {
  readonly name = 'find_customers';
  readonly label = 'Buscando clientes';
  readonly description =
    'Busca clientes por nombre (coincidencia parcial, sin distinguir mayúsculas), devuelve id, nombre, contacto enmascarado y última visita.';
  readonly inputSchema = {
    type: 'object',
    additionalProperties: false,
    required: ['query'],
    properties: {
      query: { type: 'string', minLength: 1, maxLength: 100 },
      limit: { type: 'integer', minimum: 1, maximum: 10, default: 5 },
    },
  };

  constructor(private readonly customersService: CustomersService) {}

  parseInput(raw: unknown): FindCustomersInput {
    const input = expectObject(raw);
    assertAllowedKeys(input, ['query', 'limit']);
    const query = optionalString(input, 'query', { min: 1, max: 100 });
    if (!query) {
      throw new ToolInputError(
        'El parámetro "query" es obligatorio (1..100 caracteres).',
        'INVALID_INPUT',
      );
    }
    const limit = optionalInteger(input, 'limit', {
      min: 1,
      max: 10,
      defaultValue: 5,
    });
    return { query, ...(limit !== undefined ? { limit } : {}) };
  }

  async execute(
    input: FindCustomersInput,
    ctx: ToolContext,
  ): Promise<ToolExecutionResult> {
    const limit = input.limit ?? 5;
    const customers = await this.customersService.searchCustomersByName(
      input.query,
      limit,
    );
    const items = customers.map((customer) => {
      const maskedPhone = maskPhone(customer.phone);
      const maskedEmail = maskEmail(customer.email);
      return {
        customerId: customer.id,
        name: sanitizeName(customer.name),
        ...(maskedPhone !== null ? { maskedPhone } : {}),
        ...(maskedEmail !== null ? { maskedEmail } : {}),
        lastVisitAt: customer.lastVisitAt
          ? customer.lastVisitAt.toISOString()
          : null,
      };
    });
    const truncated = items.length >= limit;

    const data = {
      items,
      truncated,
    };

    const block: AiChatBlock = {
      type: 'table',
      title: 'Clientes encontrados',
      columns: [
        { key: 'name', label: 'Cliente', format: 'text' },
        { key: 'maskedPhone', label: 'Teléfono', format: 'text' },
        { key: 'maskedEmail', label: 'Email', format: 'text' },
        { key: 'lastVisitAt', label: 'Última visita', format: 'datetime' },
      ],
      rows: items.map((item) => ({
        name: item.name,
        maskedPhone: item.maskedPhone ?? null,
        maskedEmail: item.maskedEmail ?? null,
        lastVisitAt: item.lastVisitAt,
      })),
      ...(truncated ? { truncated: true } : {}),
      meta: { timezone: ctx.timezone },
    };

    return finalizeToolResult({
      data,
      blocks: [block],
      summary: `Búsqueda "${input.query}": ${items.length} clientes`,
      rowCount: items.length,
      truncated,
    });
  }
}
