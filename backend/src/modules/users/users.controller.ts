import { Body, Controller, Get, Patch, UseGuards } from '@nestjs/common';
import { JwtAuthGuard, AuthUser } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/guards/current-user.decorator';
import { UsersService } from './users.service';
import { UpdateUserDto } from './dto/update-user.dto';

const view = (u: { id: string; address: string; displayName: string | null; createdAt: Date }) => ({
  id: u.id, address: u.address, displayName: u.displayName, createdAt: u.createdAt,
});

@Controller('users')
@UseGuards(JwtAuthGuard)
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get('me')
  async me(@CurrentUser() user: AuthUser) {
    return view(await this.users.findById(user.userId));
  }

  @Patch('me')
  async update(@CurrentUser() user: AuthUser, @Body() dto: UpdateUserDto) {
    return view(await this.users.update(user.userId, dto));
  }
}
