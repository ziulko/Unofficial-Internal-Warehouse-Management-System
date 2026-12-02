import {mutate} from '@/lib/api';
export class AssignmentContactActions {
 static sendNotification(id:number,requestId:string){return mutate('/inventory/assignments/'+id+'/notification',{requestId});}
 static openConversation(id:number,requestId:string){return mutate<{channelId:number}>('/inventory/assignments/'+id+'/message',{requestId});}
 static sendEmail(_id:number):void { /* Future integration. */ }
}
