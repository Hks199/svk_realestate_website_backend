import Joi from "joi";
import { ROLES } from "../constants/index.js";
import { strongPassword } from "./auth.validator.js";
import { email, pagination, personName, phone, searchText } from "./common.validator.js";

export const createUserSchema = Joi.object({
  name: personName.required(),
  email: email.required(),
  phone,
  password: strongPassword.required(),
  role: Joi.string()
    .valid(...ROLES)
    .default("sales"),
});

export const updateUserSchema = Joi.object({
  name: personName,
  phone: phone.allow(""),
  role: Joi.string().valid(...ROLES),
  isActive: Joi.boolean(),
}).min(1);

export const listUsersQuery = Joi.object({
  ...pagination,
  role: Joi.string().valid(...ROLES),
  isActive: Joi.boolean(),
  q: searchText,
});

/** Admin sets a new password for a team member (e.g. they forgot theirs). */
export const resetPasswordSchema = Joi.object({
  password: strongPassword.required(),
});
