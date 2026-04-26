import Joi from 'joi';
import { Request, Response, NextFunction } from 'express';
import { ErrorCodes, ValidationError } from '../../utils';

type ValidateTarget = 'body' | 'query' | 'params';

export function validate(schema: Joi.ObjectSchema, target: ValidateTarget = 'body') {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const { error, value } = schema.validate(req[target], { abortEarly: false, stripUnknown: true });
    if (error) {
      const msg = error.details.map((d) => d.message).join('; ');
      return next(new ValidationError(ErrorCodes.VALIDATION_ERROR, msg));
    }
    req[target] = value;
    next();
  };
}
