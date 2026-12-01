/** Zero-dependency data-first / data-last dual helper matching Effect's `Function.dual`. */
export function dual<
  DataLast extends (...args: Array<any>) => any,
  DataFirst extends (...args: Array<any>) => any,
>(arity: Parameters<DataFirst>['length'], body: DataFirst): DataLast & DataFirst {
  return function (this: unknown, ...args: Array<unknown>) {
    if (args.length >= arity) {
      return body.apply(this, args as Parameters<DataFirst>)
    }
    return (self: unknown) => body.apply(this, [self, ...args] as Parameters<DataFirst>)
  } as DataLast & DataFirst
}
