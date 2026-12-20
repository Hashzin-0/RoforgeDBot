export function dequeueFair(queue,lastUser) {
 const index=queue.findIndex(item=>item.userId!==lastUser);
 return queue.splice(index<0?0:index,1)[0];
}
