import Joi from "joi";
import { email } from "./common.validator.js";

/** 8–72 chars (bcrypt limit), upper, lower, digit and symbol. */
export const strongPassword = Joi.string()
  .min(8)
  .max(72)
  .pattern(/[a-z]/, "lowercase")
  .pattern(/[A-Z]/, "uppercase")
  .pattern(/\d/, "number")
  .pattern(/[^A-Za-z0-9]/, "symbol")
  .messages({
    "string.pattern.name": "must include at least one {#name} character",
  });

export const loginSchema = Joi.object({
  email: email.required(),
  password: Joi.string().max(72).required(),
});

export const changePasswordSchema = Joi.object({
  currentPassword: Joi.string().max(72).required(),
  newPassword: strongPassword
    .invalid(Joi.ref("currentPassword"))
    .required()
    .messages({ "any.invalid": "must be different from the current password" }),
});
