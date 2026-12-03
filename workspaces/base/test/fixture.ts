import {
  Config,
  config,
  Field,
  Inject,
  Injectable,
  Input,
  logger,
  NotFoundError,
  Output,
} from '@leyyo/core';
import { contract, Get, HttpApi, Path } from '@leyyo/common-http';
import { Remote } from '@leyyo/http';
import { Controller } from '@leyyo/server';

@Config('test.fixture.Orders', { prefix: 'ORDERS' })
class OrdersConfig {
  @Field('leyyo.core.PlainText')
  currency = 'EUR';
}

export class OrderDto {
  @Field('leyyo.core.PlainText')
  id!: string;
  @Field('number')
  total!: number;
  @Field('leyyo.core.PlainText')
  currency!: string;
}

export class OrderParams {
  @Path()
  @Field('leyyo.core.PlainText')
  id!: string;
}

@Injectable()
export class OrderRepo {
  find(id: string): { id: string; total: number; secret: string } | undefined {
    return id === 'o1' ? { id, total: 12.5, secret: 'hidden' } : undefined;
  }
}

@Controller({ path: '/orders' })
export class OrderController {
  @Inject(OrderRepo)
  accessor repo!: OrderRepo;

  @Get('/:id')
  @Input(OrderParams)
  @Output(OrderDto)
  get(input: OrderParams): OrderDto {
    const order = this.repo.find(input.id);
    if (order === undefined) {
      logger.warn('order missing', { id: input.id });
      throw new NotFoundError({ entity: 'order', id: input.id });
    }
    return Object.assign(new OrderDto(), order, { currency: config.get(OrdersConfig).currency });
  }
}

/** The contract of the order routes, as another service sees them. */
@HttpApi('/orders')
class OrderApi {
  @Get('/:id')
  @Input(OrderParams)
  @Output(OrderDto)
  get(input: OrderParams): Promise<OrderDto> {
    return contract(input);
  }
}

/** The remote of the order service; the test kit sends it to the in-memory server. */
@Remote({ baseUrl: 'https://orders/orders-api', timeoutMs: 1000 })
export class OrderRemote extends OrderApi {}
