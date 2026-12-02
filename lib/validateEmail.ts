import { type ArgumentValue, ValidationError } from "@cliffy/command";

const EMAIL_REGEX = /^[^@]+@[^@]+$/;

export function validateEmail({ value }: Pick<ArgumentValue, "value">): string {
  if (!EMAIL_REGEX.test(value)) {
    throw new ValidationError(`"${value}" is not a valid email address.`);
  }
  return value;
}
