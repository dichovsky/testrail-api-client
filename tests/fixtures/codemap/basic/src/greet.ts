const PRIVATE_CONST = 'not exposed';

export type Greeting = { message: string };

export function greet(name: string): Greeting {
    return { message: `Hello, ${name} (${PRIVATE_CONST})` };
}
