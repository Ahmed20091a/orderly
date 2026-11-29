import { demoStore } from "@/lib/demo/store";

export const rawSignUp = demoStore.signUp.bind(demoStore);
export const rawCustomerSignUp = demoStore.customerSignUp.bind(demoStore);

const finish = (result: ReturnType<typeof rawSignUp>, email: string, password: string) => {
  if ("error" in result || !result.session.confirmToken) return result;
  demoStore.confirmEmail(result.session.confirmToken);
  return demoStore.signIn(email, password);
};

demoStore.signUp = ((input: Parameters<typeof rawSignUp>[0]) => finish(rawSignUp(input), input.email.toLowerCase().trim(), input.password)) as typeof demoStore.signUp;
demoStore.customerSignUp = ((input: Parameters<typeof rawCustomerSignUp>[0]) => finish(rawCustomerSignUp(input), input.email.toLowerCase().trim(), input.password)) as typeof demoStore.customerSignUp;
